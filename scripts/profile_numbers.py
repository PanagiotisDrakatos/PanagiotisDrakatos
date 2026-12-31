"""Build the public Numbers feed from the exact Metrics revision and GitHub's public profile."""
from datetime import datetime, timezone
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

LOGIN = "PanagiotisDrakatos"
REPO = f"{LOGIN}/{LOGIN}"
API = f"repos/{REPO}"
BRANCH = "profile-numbers"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def gh(*args, body=None):
    cmd = ["gh", "api", *args]
    if body is not None:
        cmd.extend(["--input", "-"])
    result = subprocess.run(cmd, input=json.dumps(body).encode() if body else None,
                            stdout=subprocess.PIPE, check=True, timeout=65)
    return json.loads(result.stdout)


def text(node):
    return " ".join(" ".join(node.itertext()).split())


def number(s):
    return int(re.sub(r"[,\s\u202f]", "", s))


def read_metrics(data):
    require(0 < len(data) < 3_000_000 and b"<!DOCTYPE" not in data, "Invalid SVG")
    root = ET.fromstring(data)
    for node in root.iter():
        node.tag = node.tag.split("}")[-1]
    fields = [text(n) for n in root.iter() if n.tag in ("h2", "div")
              and "field" in n.get("class", "").split()]

    def count(label, optional=False):
        pattern = label.replace("#", r"(\d(?:[\d, ]*\d)?)")
        matches = [number(m[1]) for item in fields if (m := re.fullmatch(pattern, item, re.I))]
        if not matches and optional:
            return None
        require(len(matches) == 1, "Missing or ambiguous metric " + label)
        return matches[0]

    values = {k: count(v) for k, v in {
        "repos": "# Repositor(?:y|ies)", "stars": "# Stargazers?", "forks": "# Forkers?",
        "followers": "Followed by # users?", "commits": "# Commits?",
        "pulls": "# Pull requests? opened", "issues": "# Issues? opened",
        "reviews": "# Pull requests? reviewed", "comments": "# issue comments?"
    }.items()}
    values["reputation"] = count("# reputation points?", optional=True)

    def followup(title, mandatory):
        found = [n for n in root.iter("section") if any(text(h) == title for h in n.findall("h3"))
                 and any("followup" in d.get("class", "").split() for d in n.findall("div"))]
        require(len(found) == 1, "Missing " + title + " follow-up")
        parts = {}
        for span in found[0].iter("span"):
            if "no-wrap" not in span.get("class", "").split():
                continue
            match = re.fullmatch(r"([\d, ]+)\s+(open|closed|merged|drafts?|skipped)", text(span), re.I)
            require(match, "Unknown follow-up state")
            key = match[2].lower()
            key = "drafts" if key == "draft" else key
            require(key not in parts, "Duplicate follow-up state")
            parts[key] = number(match[1])
        require(set(mandatory) <= parts.keys(), "Incomplete " + title + " status")
        return parts

    footer = text(next(root.iter("footer")))
    stamp = re.search(r"Last updated (\d{1,2} \w+ \d{4}, \d\d:\d\d:\d\d) \(timezone ([\w/+-]+)\)", footer)
    require(stamp, "Unrecognized Metrics timestamp")
    return {
        "values": values,
        "pulls": followup("Pull requests", ("open", "merged", "closed")),
        "issues": followup("Issues", ("open", "closed")),
        "updated": stamp[1] + " · " + stamp[2],
        "includesPrivate": "include private contributions" in footer,
    }


class Badges(HTMLParser):
    def __init__(self):
        super().__init__()
        self.badges = {}
        self.current = None
        self.tier = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "img" and a.get("data-hovercard-type") == "achievement":
            name = a.get("alt", "").removeprefix("Achievement: ").strip()
            if re.fullmatch(r"[\w .+'-]{1,70}", name):
                self.current = name
                self.badges.setdefault(name, 1)
        if tag == "span" and self.current:
            self.tier = "achievement-tier-label" in a.get("class", "").split()

    def handle_data(self, data):
        if self.tier and self.current and (m := re.fullmatch(r"[x×](\d{1,3})", data.strip())):
            self.badges[self.current] = int(m[1])

    def handle_endtag(self, tag):
        if tag == "span":
            self.tier = False
        if tag == "a":
            self.current = None
            self.tier = False


def achievements():
    page = Request("https://github.com/" + LOGIN, headers={"User-Agent": "GitHubProfileNumbers/1.0"})
    with urlopen(page, timeout=14) as response:
        parser = Badges()
        parser.feed(response.read(2_000_000).decode("utf-8"))
    require(parser.badges, "No public achievement badges")
    return [name + (f" ×{tier}" if tier > 1 else "") for name, tier in parser.badges.items()]


def calendar(now):
    # The runner uses the repository token only. Restrict repository names to public projects.
    start = int(gh(f"users/{LOGIN}")["created_at"][:4])
    years = list(range(start, now.year + 1))
    fields = " ".join(
        f'y{y}: contributionsCollection(from:"{y}-01-01T00:00:00Z",to:"{y}-12-31T23:59:59Z")'
        '{contributionCalendar{totalContributions}}' for y in years)
    selection = ('repositories(first:100,ownerAffiliations:OWNER,privacy:PUBLIC,'
                 'orderBy:{field:CREATED_AT,direction:DESC})'
                 '{totalCount nodes{name createdAt isFork isPrivate}}')
    q = 'query{user(login:"' + LOGIN + '"){' + fields + ' ' + selection + '}}'
    user = gh("graphql", "-f", "query=" + q)["data"]["user"]
    totals = [[y, user[f"y{y}"]["contributionCalendar"]["totalContributions"]] for y in years]
    projects = user["repositories"]
    require(all(type(v) is int and v >= 0 for _, v in totals), "Invalid calendar")
    return {"years": totals, "publicRepos": projects["totalCount"],
            "repos": sorted([r["createdAt"][:10], r["name"]] for r in projects["nodes"]
                            if not r["isPrivate"] and not r["isFork"])}


def build():
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    require(re.fullmatch(r"[a-f0-9]{40}", sha), "Invalid source revision")
    data = subprocess.check_output(["git", "show", "HEAD:github-metrics.svg"])
    now = datetime.now(timezone.utc)
    result = dict(schema=1, commit=sha, digest=sha256(data).hexdigest(),
                  taken=now.isoformat(timespec="seconds"), **read_metrics(data))
    for name, collect in [("calendar", lambda: calendar(now)), ("awards", achievements)]:
        for attempt in range(3):
            try:
                result[name] = collect()
                break
            except Exception as error:
                if attempt < 2:
                    time.sleep(2**attempt)
                else:
                    print(f"::warning::Public {name} unavailable ({type(error).__name__})")
                    result[name] = None
    return result


def publish(doc):
    # Keep the generated data off main so it cannot trigger Metrics or modify the site.
    target = f"heads/{BRANCH}"
    refs = gh(f"{API}/git/matching-refs/{target}")
    refs = [r for r in refs if r["ref"] == "refs/" + target]
    parents = [refs[0]["object"]["sha"]] if refs else []
    if parents:
        before = gh(f"{API}/git/trees/{parents[0]}")
        require([i["path"] for i in before["tree"]] == ["numbers.json"], "Unexpected feed branch")
    data = json.dumps(doc, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n"
    tree = gh(f"{API}/git/trees", "-X", "POST", body={"tree": [
        {"path": "numbers.json", "type": "blob", "mode": "100644", "content": data}]})
    commit = gh(f"{API}/git/commits", "-X", "POST", body={
        "message": "Refresh profile numbers from " + doc["commit"][:12],
        "tree": tree["sha"], "parents": parents})
    if parents:
        gh(f"{API}/git/refs/{target}", "-X", "PATCH", body={"sha": commit["sha"], "force": False})
    else:
        gh(f"{API}/git/refs", "-X", "POST", body={"ref": "refs/" + target, "sha": commit["sha"]})
    print("Published numbers.json at " + commit["sha"])


if __name__ == "__main__":
    document = build()
    if sys.argv[1:] == ["--publish"]:
        publish(document)
    else:
        print(json.dumps(document, ensure_ascii=False, indent=2))
