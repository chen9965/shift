"""Collect source-backed GitHub demand signals for the launch plan's local fact store."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import subprocess


def gh(*args):
    result = subprocess.run(["gh", "api", *args], capture_output=True, encoding="utf-8", check=True, timeout=45)
    return json.loads(result.stdout)


def repo_name(value):
    if not re.fullmatch(r"[\w.-]+/[\w.-]+", value) or any(p in (".", "..") for p in value.split("/")):
        raise argparse.ArgumentTypeError("Expected a GitHub owner/repository name.")
    return value


STAR_QUERY = """
query($owner:String!,$name:String!,$after:String) {
  repository(owner:$owner,name:$name) {
    stargazerCount forkCount url
    stargazers(first:100,after:$after,orderBy:{field:STARRED_AT,direction:DESC}) {
      totalCount edges { starredAt } pageInfo { endCursor hasNextPage }
    }
  }
}
"""


def observe(repository, cutoff, observed, page_limit):
    owner, name = repository.split("/")
    args = ["graphql", "-f", "query=" + STAR_QUERY, "-f", "owner=" + owner, "-f", "name=" + name]
    recent = 0
    cursor = None
    prefix = "github." + repository.lower() + "."
    for _ in range(page_limit):
        doc = gh(*args, *(["-f", "after=" + cursor] if cursor else []))
        if doc.get("errors") or not doc["data"]["repository"]:
            raise ValueError(f"GitHub returned no star history for {repository}")
        repo = doc["data"]["repository"]
        if cursor is None:
            stars, forks, url = repo["stargazerCount"], repo["forkCount"], repo["url"]
        page = repo["stargazers"]
        if cursor is None:
            totals = [(prefix + "stars", stars, url), (prefix + "forks", forks, url)]
            if (stars and not page["edges"]) or page["totalCount"] < stars:
                return totals + [(prefix + "star_dates", "unavailable", url + "/stargazers")]
        elif not page["edges"]:
            return totals + [(prefix + "star_dates", "incomplete", url + "/stargazers")]
        timestamps = [datetime.fromisoformat(edge["starredAt"].replace("Z", "+00:00")) for edge in page["edges"]]
        recent += sum(cutoff <= timestamp <= observed for timestamp in timestamps)
        more = page["pageInfo"]["hasNextPage"] and bool(timestamps) and timestamps[-1] >= cutoff
        if not more:
            break
        cursor = page["pageInfo"]["endCursor"]
    trend = "stars_7d_retained.lower_bound" if more else "stars_7d_retained"
    return totals + [(prefix + trend, recent, url + "/stargazers")]


def traffic(project):
    result = []
    for category in ("views", "clones"):
        api = f"repos/{project}/traffic/{category}"
        doc = gh(api)
        for key in ("count", "uniques"):
            result.append((f"github.{project.lower()}.{category}_14d.{key}", doc[key], "https://api.github.com/" + api))
    return result


def save(db, observations, captured):
    with sqlite3.connect(db, timeout=20) as conn:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS fact (
          id TEXT PRIMARY KEY, value TEXT NOT NULL, unit TEXT, kind TEXT NOT NULL,
          source_url TEXT NOT NULL, captured_at TEXT NOT NULL, hash TEXT NOT NULL,
          derived_from TEXT, stale_after TEXT);
        CREATE TABLE IF NOT EXISTS fact_history (
          id TEXT, hash TEXT, value TEXT, captured_at TEXT, PRIMARY KEY(id, hash));
        """)
        for key, value, url in observations:
            kind, unit = ("number", "count") if isinstance(value, int) else ("string", None)
            value = str(value)
            digest = hashlib.sha256("\x1f".join((key, value, url, captured)).encode()).hexdigest()
            conn.execute("INSERT INTO fact_history VALUES (?,?,?,?) ON CONFLICT DO NOTHING", (key, digest, value, captured))
            # A partial observation must never masquerade as an exact seven-day count.
            if key.endswith(".star_dates"):
                base = key.removesuffix("star_dates") + "stars_7d_retained"
                conn.execute("DELETE FROM fact WHERE id IN (?,?) AND captured_at<=?", (base, base + ".lower_bound", captured))
            elif key.endswith("stars_7d_retained.lower_bound"):
                base = key.removesuffix("stars_7d_retained.lower_bound")
                conn.execute("DELETE FROM fact WHERE id IN (?,?) AND captured_at<=?", (base + "stars_7d_retained", base + "star_dates", captured))
            elif key.endswith(".stars_7d_retained"):
                base = key.removesuffix("stars_7d_retained")
                conn.execute("DELETE FROM fact WHERE id IN (?,?) AND captured_at<=?", (key + ".lower_bound", base + "star_dates", captured))
            conn.execute("""
              INSERT INTO fact(id,value,unit,kind,source_url,captured_at,hash) VALUES(?,?,?,?,?,?,?)
              ON CONFLICT(id) DO UPDATE SET value=excluded.value,unit=excluded.unit,kind=excluded.kind,source_url=excluded.source_url,
                  captured_at=excluded.captured_at,hash=excluded.hash WHERE excluded.captured_at>=fact.captured_at
            """, (key, value, unit, kind, url, captured, digest))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repository", type=repo_name, nargs="+")
    parser.add_argument("--db", required=True, type=Path, help="local launch fact store")
    parser.add_argument("--traffic", type=repo_name, help="include 14-day traffic for this project with maintainer access")
    parser.add_argument("--pages", type=int, default=8, help="maximum pages of 100 star dates per repository")
    args = parser.parse_args()
    if not 1 <= args.pages <= 100:
        parser.error("--pages must be between 1 and 100")
    observed = datetime.now(timezone.utc)
    cutoff = observed - timedelta(days=7)
    captured = observed.isoformat(timespec="seconds")
    repos = list(dict.fromkeys(s.lower() for s in args.repository))
    with ThreadPoolExecutor(max_workers=3) as pool:
        facts = [row for group in pool.map(lambda repo: observe(repo, cutoff, observed, args.pages), repos) for row in group]
    if args.traffic:
        facts.extend(traffic(args.traffic))
    args.db.parent.mkdir(parents=True, exist_ok=True)
    save(args.db, facts, captured)
    print(json.dumps({"captured_at": captured, "facts": [{"id": k, "value": v, "source_url": u} for k, v, u in facts]}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
