"""Sign in with Google (OpenID Connect, authorization code flow with PKCE).

https://developers.google.com/identity/openid-connect/openid-connect
We ask only for the name and email. The ID token comes straight from Google over HTTPS in
answer to our own secret, so (as Google documents) its signature need not be checked again;
who issued it, who it is for, its expiry and our nonce are.
"""

import base64
import hashlib
import json
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request

from django.conf import settings

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
ISSUERS = {"https://accounts.google.com", "accounts.google.com"}


class GoogleError(Exception):
    pass


def configured() -> bool:
    return bool(settings.GOOGLE_LOGIN_CLIENT_ID and settings.GOOGLE_LOGIN_CLIENT_SECRET)


def redirect_uri() -> str:
    return f"{settings.APP_URL}/api/v1/community/google/callback"


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def begin() -> tuple[str, dict]:
    """The Google address to send the visitor to, and what to remember until they return."""
    kept = {k: secrets.token_urlsafe(32) for k in ("state", "nonce", "verifier")}
    query = {
        "client_id": settings.GOOGLE_LOGIN_CLIENT_ID,
        "redirect_uri": redirect_uri(),
        "response_type": "code",
        "scope": "openid email profile",
        "state": kept["state"],
        "nonce": kept["nonce"],
        "code_challenge": _b64(hashlib.sha256(kept["verifier"].encode()).digest()),
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    return f"{AUTH_URL}?{urllib.parse.urlencode(query)}", kept


def _exchange(code: str, verifier: str) -> dict:
    body = urllib.parse.urlencode(
        {
            "code": code,
            "client_id": settings.GOOGLE_LOGIN_CLIENT_ID,
            "client_secret": settings.GOOGLE_LOGIN_CLIENT_SECRET,
            "redirect_uri": redirect_uri(),
            "grant_type": "authorization_code",
            "code_verifier": verifier,
        }
    ).encode()
    try:
        with urllib.request.urlopen(TOKEN_URL, data=body, timeout=10) as response:
            return json.load(response)
    except (urllib.error.URLError, TimeoutError, ValueError) as error:
        raise GoogleError("Google did not answer the sign-in.") from error


def finish(code: str, kept: dict) -> dict:
    """The person's Google id, name and email. Raises GoogleError if anything is off."""
    token = _exchange(code, kept["verifier"]).get("id_token", "")
    try:
        payload = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        good = (
            claims["iss"] in ISSUERS
            and claims["aud"] == settings.GOOGLE_LOGIN_CLIENT_ID
            and claims["exp"] > time.time() - 60
            and secrets.compare_digest(claims["nonce"], kept["nonce"])
            and claims.get("email_verified") is True
        )
        found = {"google_id": str(claims["sub"]), "email": claims["email"]}
    except (IndexError, KeyError, TypeError, ValueError, AttributeError) as error:
        raise GoogleError("Google's answer could not be read.") from error
    if not good or not found["google_id"]:
        raise GoogleError("Google's answer did not match this sign-in.")
    found["name"] = (str(claims.get("name") or "") or found["email"].split("@")[0])[:150]
    return found
