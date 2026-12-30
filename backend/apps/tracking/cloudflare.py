"""Cloudflare's own numbers for R2 (photo storage), from its GraphQL Analytics API.

https://developers.cloudflare.com/r2/platform/metrics-analytics/, read on 30 December 2026.
Needs CLOUDFLARE_API_TOKEN: a token that can only read account analytics. Without it the
dashboard still shows the storage size, which it measures itself.
"""

import json
import re
import urllib.error
import urllib.request
from datetime import datetime

from django.conf import settings
from django.utils import timezone

URL = "https://api.cloudflare.com/client/v4/graphql"

# https://developers.cloudflare.com/r2/pricing/#class-a-operations
CLASS_A = {
    "ListBuckets", "PutBucket", "ListObjects", "PutObject", "CopyObject",
    "CompleteMultipartUpload", "CreateMultipartUpload", "LifecycleStorageTierTransition",
    "ListMultipartUploads", "UploadPart", "UploadPartCopy", "ListParts", "PutBucketEncryption",
    "PutBucketCors", "PutBucketLifecycleConfiguration",
}  # fmt: skip
CLASS_B = {
    "HeadBucket", "HeadObject", "GetObject", "UsageSummary", "GetBucketEncryption",
    "GetBucketLocation", "GetBucketCors", "GetBucketLifecycleConfiguration",
}  # fmt: skip

QUERY = """
query R2($account: string!, $start: Time, $end: Time) {
  viewer { accounts(filter: { accountTag: $account }) {
    operations: r2OperationsAdaptiveGroups(
      limit: 10000, filter: { datetime_geq: $start, datetime_leq: $end }
    ) { sum { requests } dimensions { actionType } }
    storage: r2StorageAdaptiveGroups(
      limit: 10000, filter: { datetime_geq: $start, datetime_leq: $end }, orderBy: [datetime_DESC]
    ) { max { objectCount payloadSize metadataSize } dimensions { datetime bucketName } }
  } }
}"""


class CloudflareError(Exception):
    pass


def account_id() -> str:
    """R2's address starts with the account ID."""
    found = re.match(r"https://([0-9a-f]{32})\.", settings.S3_ENDPOINT_INTERNAL)
    return found.group(1) if found else ""


def configured() -> bool:
    return bool(settings.CLOUDFLARE_API_TOKEN and account_id())


def _ask(query: str, variables: dict) -> dict:
    request = urllib.request.Request(
        URL,
        data=json.dumps({"query": query, "variables": variables}).encode(),
        headers={
            "Authorization": f"Bearer {settings.CLOUDFLARE_API_TOKEN}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            answer = json.loads(response.read())
    except urllib.error.HTTPError as exc:
        if exc.code in (400, 401, 403):
            raise CloudflareError("Cloudflare refused the API token.") from exc
        raise CloudflareError(f"Cloudflare answered with error {exc.code}.") from exc
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        raise CloudflareError("Could not reach Cloudflare.") from exc
    if answer.get("errors"):
        raise CloudflareError(str(answer["errors"][0].get("message", "Unknown error"))[:200])
    accounts = ((answer.get("data") or {}).get("viewer") or {}).get("accounts") or []
    if not accounts:
        raise CloudflareError("The API token cannot read this Cloudflare account.")
    return accounts[0]


def month_so_far(now: datetime | None = None) -> dict:
    """Requests and storage of the whole account since the 1st: the free allowance is shared."""
    now = now or timezone.now()
    start = timezone.localtime(now).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    account = _ask(
        QUERY,
        {"account": account_id(), "start": start.isoformat(), "end": now.isoformat()},
    )
    actions: dict[str, int] = {}
    for row in account["operations"]:
        name = row["dimensions"]["actionType"]
        actions[name] = actions.get(name, 0) + row["sum"]["requests"]

    # R2 bills the average of each day's highest size, over all buckets together.
    peaks: dict[str, dict[str, int]] = {}
    buckets: dict[str, dict] = {}
    for row in account["storage"]:  # newest first
        at = timezone.localtime(datetime.fromisoformat(row["dimensions"]["datetime"]))
        bucket = row["dimensions"]["bucketName"]
        size = row["max"]["payloadSize"] + row["max"]["metadataSize"]
        day = peaks.setdefault(at.date().isoformat(), {})
        day[bucket] = max(day.get(bucket, 0), size)
        buckets.setdefault(bucket, {"bytes": size, "objects": row["max"]["objectCount"]})
    return {
        "class_a": sum(n for name, n in actions.items() if name in CLASS_A),
        "class_b": sum(n for name, n in actions.items() if name in CLASS_B),
        "actions": dict(sorted(actions.items(), key=lambda a: -a[1])),
        "daily_bytes": {day: sum(sizes.values()) for day, sizes in sorted(peaks.items())},
        "buckets": dict(sorted(buckets.items(), key=lambda b: -b[1]["bytes"])),
        "bytes": sum(b["bytes"] for b in buckets.values()),
    }
