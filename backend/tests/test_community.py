"""The community: who can read and write, Google sign-in, reports, and Top studios."""

import base64
import json
import time
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from django.utils import timezone

from apps.accounts.models import User
from apps.billing.models import Subscription
from apps.community import google
from apps.community.models import Comment, Like, Member, Post
from apps.core import storage, tenancy
from apps.showcase.models import PagePhoto, StudioPage
from apps.studios.models import Studio

from .conftest import PASSWORD
from .test_clients import outbox  # noqa: F401 - shared fixture
from .test_showcase import bucket, picture  # noqa: F401 - shared fixture

pytestmark = pytest.mark.django_db
C = "/api/v1/community"


class Browser(Client):
    """A browser that sends the CSRF token, as the app does."""

    def __init__(self):
        super().__init__(enforce_csrf_checks=True)

    def send(self, method, path, data=None, **files):
        self.get("/api/v1/auth/csrf")
        extra = {"HTTP_X_CSRFTOKEN": self.cookies["csrftoken"].value}
        if files:
            return self.post(f"{C}/{path}", {**(data or {}), **files}, **extra)
        return getattr(self, method)(
            f"{C}/{path}", json.dumps(data or {}), content_type="application/json", **extra
        )


def person(name="Priya", blocked=False):
    member = Member.objects.create(
        google_id=name, name=name, email=f"{name.lower()}@gmail.test", blocked=blocked
    )
    browser = Browser()
    session = browser.session
    session["community_member_id"] = str(member.pk)
    session.save()
    browser.cookies["sessionid"] = session.session_key
    browser.member = member
    return browser


@pytest.fixture
def make_live(make_studio, bucket, monkeypatch):  # noqa: F811
    monkeypatch.setattr(storage, "delete_keys", lambda keys: [bucket.pop(k) for k in keys])

    def make(slug, live=True):
        studio, owner = make_studio(slug)
        with tenancy.bypass_rls():
            StudioPage.objects.create(studio=studio, published=live, areas="Chennai")
        browser = Browser()
        browser.login(username=owner.email, password=PASSWORD)
        browser.studio = studio
        return browser

    return make


@pytest.fixture
def lens(make_live):
    return make_live("lens")


def write(browser, text="Hello", **files):
    r = browser.send("post", "posts", {"text": text}, **files)
    assert r.status_code == 201, r.content
    return r.json()


def feed(browser=None, query=""):
    return (browser or Client()).get(f"{C}/posts{query}").json()["results"]


def photo():
    return SimpleUploadedFile("a.webp", picture((1200, 800)))


class TestPosting:
    def test_anyone_can_read_only_signed_in_people_write(self, lens):
        post = write(lens, "Our new work")
        (seen,) = feed()
        assert seen["text"] == "Our new work" and seen["mine"] is False
        assert seen["author"] == {
            "kind": "studio",
            "name": "Lens",
            "place": "Chennai",
            "slug": "lens",
        }
        stranger = Browser()
        for method, path in (
            ("post", "posts"),
            ("put", f"posts/{post['id']}/like"),
            ("post", f"posts/{post['id']}/comments"),
            ("post", "reports"),
            ("delete", f"posts/{post['id']}"),
        ):
            assert stranger.send(method, path, {"text": "x"}).status_code == 403, path

    def test_requests_from_other_sites_are_refused(self, lens):
        priya = person()
        r = priya.post(f"{C}/posts", {"text": "x"}, content_type="application/json")
        assert r.status_code == 403 and Post.objects.count() == 0

    def test_studio_photos(self, lens, bucket):  # noqa: F811
        post = write(lens, "", photos=[photo(), photo()])
        assert len(post["photos"]) == 2 and post["photos"][0]["width"] == 1200
        assert len(bucket) == 4 and post["photos"][0]["small_url"] != post["photos"][0]["url"]
        assert lens.send("delete", f"posts/{post['id']}").status_code == 204 and bucket == {}

    def test_mistakes(self, lens, bucket):  # noqa: F811
        assert "text" in lens.send("post", "posts", {"text": "  "}).json()
        assert lens.send("post", "posts", {"text": "x" * 2001}).status_code == 400
        assert lens.send("post", "posts", photos=[photo() for _ in range(7)]).status_code == 400
        bad = SimpleUploadedFile("a.webp", b"not a photo")
        assert lens.send("post", "posts", photos=[photo(), bad]).status_code == 400
        assert Post.objects.count() == 0 and bucket == {}

    def test_visitors_write_words_but_not_photos(self, bucket):  # noqa: F811
        priya = person()
        assert write(priya, "Looking for a studio in Madurai")["author"]["kind"] == "person"
        assert priya.send("post", "posts", photos=[photo()]).status_code == 403
        assert "gmail" not in Client().get(f"{C}/posts").content.decode()

    def test_a_studio_needs_a_live_page_and_a_confirmed_email(self, make_live):
        draft = make_live("draft", live=False)
        r = draft.send("post", "posts", {"text": "x"})
        assert r.status_code == 403 and "Publish" in r.json()["detail"]
        assert draft.get(f"{C}/me").json()["me"]["can_post"] is False
        lens = make_live("lens")
        with tenancy.bypass_rls():
            User.objects.update(email_verified_at=None)
        assert "Confirm" in lens.send("post", "posts", {"text": "x"}).json()["detail"]

    def test_only_the_writer_deletes(self, lens, make_live):
        post = write(lens)
        for other in (make_live("other"), person()):
            assert other.send("delete", f"posts/{post['id']}").status_code == 404
        assert len(feed()) == 1

    def test_pages_and_filters(self, lens):
        priya = person()
        for n in range(8):
            write(lens, f"s{n}")
        for n in range(4):
            write(priya, f"p{n}")
        first = Client().get(f"{C}/posts").json()
        rest = Client().get(f"{C}/posts", {"before": first["next"]}).json()
        texts = [p["text"] for p in first["results"] + rest["results"]]
        assert texts == ["p3", "p2", "p1", "p0", *(f"s{n}" for n in range(7, -1, -1))]
        assert rest["next"] is None
        assert len(feed(query="?by=people")) == 4 and len(feed(query="?by=studios")) == 8
        assert len(feed(query="?studio=lens")) == 8 and feed(query="?studio=nobody") == []
        for bad in ("x", "2026-01-01T00:00:00+00:00_x", "_"):
            assert Client().get(f"{C}/posts", {"before": bad}).status_code == 400

    def test_daily_limit(self):
        priya = person()
        for _ in range(10):
            write(priya)
        assert priya.send("post", "posts", {"text": "x"}).status_code == 429


class TestTalking:
    def test_comments(self, lens):
        priya, ravi = person(), person("Ravi")
        post = write(lens)
        path = f"posts/{post['id']}/comments"
        a = priya.send("post", path, {"text": "Lovely"}).json()
        b = ravi.send("post", path, {"text": "<b>Wow</b>"}).json()
        assert priya.send("post", path, {"text": " "}).status_code == 400
        seen = Client().get(f"{C}/{path}").json()["results"]
        assert [c["text"] for c in seen] == ["Lovely", "<b>Wow</b>"]
        assert feed()[0]["comments"] == 2
        assert ravi.send("delete", f"comments/{a['id']}").status_code == 404
        assert ravi.send("delete", f"comments/{b['id']}").status_code == 204
        # The studio may clear comments under its own post.
        assert lens.get(f"{C}/{path}").json()["results"][0]["can_delete"] is True
        assert lens.send("delete", f"comments/{a['id']}").status_code == 204

    def test_likes_count_once(self, lens):
        priya = person()
        path = f"posts/{write(lens)['id']}/like"
        for _ in range(2):
            assert priya.send("put", path, {"liked": True}).json() == {"liked": True, "likes": 1}
        assert lens.send("put", path, {"liked": True}).json()["likes"] == 2
        assert priya.send("put", path, {"liked": False}).json() == {"liked": False, "likes": 1}
        assert feed(lens)[0]["liked"] is True and feed()[0]["liked"] is False


class TestKeepingItClean:
    def test_three_reports_hide_until_checked(self, lens, outbox):  # noqa: F811
        post = write(lens, "Bad")
        outbox.clear()
        people = [person(n) for n in ("A", "B", "C", "D")]
        body = {"post": post["id"], "reason": "Spam"}
        for _ in range(3):
            assert people[0].send("post", "reports", body).status_code == 201
        people[1].send("post", "reports", body)
        assert len(feed()) == 1
        people[2].send("post", "reports", body)
        assert feed() == []
        assert Client().get(f"{C}/posts/{post['id']}").status_code == 404
        assert [m[1] for m in outbox] == [
            "Community post reported",
            "Community post hidden after reports",
        ]
        Post.objects.update(hidden=False, approved=True)
        people[3].send("post", "reports", body)
        assert len(feed()) == 1

    def test_report_a_comment(self, lens):
        priya = person()
        post = write(lens)
        c = lens.send("post", f"posts/{post['id']}/comments", {"text": "x"}).json()
        for p in (priya, person("B"), person("C")):
            assert p.send("post", "reports", {"comment": c["id"]}).status_code == 201
        assert Comment.objects.get().hidden and feed()[0]["comments"] == 0
        assert priya.send("post", "reports", {"post": "junk"}).status_code == 400

    def test_blocked_people_and_closed_studios_disappear(self, lens):
        priya = person()
        post = write(lens)
        write(priya, "Rude")
        priya.send("post", f"posts/{post['id']}/comments", {"text": "Rude"})
        priya.send("put", f"posts/{post['id']}/like", {"liked": True})
        Member.objects.update(blocked=True)
        (left,) = feed()
        assert (left["comments"], left["likes"]) == (0, 0)
        assert priya.send("post", "posts", {"text": "x"}).status_code == 403
        with tenancy.bypass_rls():
            Subscription.objects.update(
                status="trialing", trial_ends_at=timezone.now() - timedelta(days=1)
            )
        assert feed() == []

    def test_visitors_can_delete_their_account(self, lens):
        priya = person()
        write(priya)
        assert lens.send("delete", "me").status_code == 403
        assert priya.send("delete", "me").status_code == 204
        assert Member.objects.count() == 0 and feed() == []
        assert priya.get(f"{C}/me").json()["me"] is None


class TestGoogle:
    @pytest.fixture(autouse=True)
    def _google(self, settings, monkeypatch):
        settings.GOOGLE_LOGIN_CLIENT_ID = "our-id"
        settings.GOOGLE_LOGIN_CLIENT_SECRET = "our-secret"
        self.claims = {}

        def exchange(code, verifier):
            body = base64.urlsafe_b64encode(json.dumps(self.claims).encode()).rstrip(b"=")
            return {"id_token": f"head.{body.decode()}.sig"}

        monkeypatch.setattr(google, "_exchange", exchange)

    def start(self, browser, nxt="/community"):
        address = browser.get(f"{C}/google/start", {"next": nxt})["Location"]
        assert address.startswith("https://accounts.google.com/") and "our-secret" not in address
        query = {k: v[0] for k, v in parse_qs(urlsplit(address).query).items()}
        self.claims = {
            "iss": "https://accounts.google.com",
            "aud": "our-id",
            "exp": time.time() + 600,
            "nonce": query["nonce"],
            "sub": "123",
            "email": "priya@gmail.test",
            "email_verified": True,
            "name": "Priya R",
        }
        return query["state"]

    def back(self, browser, state):
        return browser.get(f"{C}/google/callback", {"state": state, "code": "abc"})["Location"]

    def test_signs_in_and_goes_back(self):
        browser = Browser()
        assert self.back(browser, self.start(browser, "/s/lens")) == "/s/lens"
        assert browser.get(f"{C}/me").json()["me"]["name"] == "Priya R"
        write(browser)
        again = Browser()
        self.back(again, self.start(again))
        assert Member.objects.count() == 1 and feed(again)[0]["mine"] is True
        assert browser.get("/api/v1/bookings").status_code == 403  # nothing of any studio
        browser.send("post", "logout")
        assert browser.get(f"{C}/me").json()["me"] is None

    def test_refuses_anything_that_does_not_match(self):
        for change in (
            {"iss": "https://evil.test"},
            {"aud": "someone-else"},
            {"exp": time.time() - 3600},
            {"nonce": "old"},
            {"email_verified": False},
            {"sub": ""},
        ):
            browser = Browser()
            state = self.start(browser)
            self.claims |= change
            assert self.back(browser, state) == "/community?login=failed", change
        browser = Browser()
        state = self.start(browser)
        assert "failed" in self.back(browser, "wrong-state")
        assert "failed" in self.back(browser, state)  # each sign-in can be tried only once
        assert Member.objects.count() == 0

    def test_only_returns_to_our_own_screens(self):
        for bad in ("https://evil.test", "//evil.test", "/community/\\evil", "/admin/", ""):
            browser = Browser()
            assert self.back(browser, self.start(browser, bad)) == "/community", bad

    def test_blocked_and_cancelled(self):
        Member.objects.create(google_id="123", name="P", email="p@x.test", blocked=True)
        browser = Browser()
        assert self.back(browser, self.start(browser)) == "/community?login=blocked"
        self.start(browser)
        r = browser.get(f"{C}/google/callback", {"error": "access_denied"})
        assert r["Location"] == "/community"

    def test_off_without_keys(self, settings):
        settings.GOOGLE_LOGIN_CLIENT_SECRET = ""
        assert Client().get(f"{C}/google/start").status_code == 404
        assert Client().get(f"{C}/me").json()["google"] is False


def test_the_pretend_visitor_exists_only_when_turned_on(settings):
    settings.COMMUNITY_TEST_LOGIN = False
    assert Browser().send("post", "test-login").status_code == 404
    settings.COMMUNITY_TEST_LOGIN = True
    assert Browser().send("post", "test-login").json()["me"]["name"] == "Test Visitor"


def test_top_studios(make_live):
    a, b, c = make_live("alpha"), make_live("beta"), make_live("gamma")
    make_live("draft", live=False)
    with tenancy.bypass_rls():
        StudioPage.objects.filter(studio=c.studio).update(featured=True)
        PagePhoto.objects.create(studio=a.studio, key="k/a.webp", width=1, height=1)
        Studio.objects.filter(pk=b.studio.pk).update(phone="919876543210")
    person().send("put", f"posts/{write(a)['id']}/like", {"liked": True})
    r = Client().get(f"{C}/studios")
    assert [s["slug"] for s in r.json()["results"]] == ["gamma", "alpha", "beta"]
    assert "k/a.jpg" in r.json()["results"][1]["cover"] and "98765" not in r.content.decode()
    top = Client().get(f"{C}/studios?top=1").json()
    assert (top["total"], len(top["results"])) == (3, 1)
    assert [s["slug"] for s in Client().get(f"{C}/studios?q=BETA").json()["results"]] == ["beta"]
    assert Like.objects.count() == 1
