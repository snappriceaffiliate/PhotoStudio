"""Email addresses whose domain cannot receive mail are refused, without real DNS."""

import dns.exception
import dns.resolver
import pytest

from apps.accounts.models import User
from apps.core import validators
from tests.conftest import PASSWORD


class FakeRecord:
    def __init__(self, exchange: str):
        self.exchange = exchange


# domain -> {record type: list of records, or an exception to raise}
ZONES = {
    "gmail.com": {"MX": [FakeRecord("gmail-smtp-in.l.google.com.")]},
    "mail-on-a.in": {"MX": dns.resolver.NoAnswer, "A": ["203.0.113.5"]},
    "nomail.example": {"MX": [FakeRecord(".")]},  # null MX: accepts no mail
    "parked.in": {
        "MX": dns.resolver.NoAnswer,
        "A": dns.resolver.NoAnswer,
        "AAAA": dns.resolver.NoAnswer,
    },
    "slow.in": {"MX": dns.exception.Timeout},
}


class FakeResolver:
    lifetime = None

    def resolve(self, domain, rtype):
        records = ZONES.get(domain)
        if records is None:
            raise dns.resolver.NXDOMAIN
        answer = records.get(rtype, dns.resolver.NoAnswer)
        if isinstance(answer, type) and issubclass(answer, Exception):
            raise answer
        return answer


@pytest.fixture
def dns_check(settings, monkeypatch):
    settings.EMAIL_DOMAIN_CHECK = True
    monkeypatch.setattr(validators.dns.resolver, "Resolver", FakeResolver)
    validators.domain_receives_mail.cache_clear()
    yield
    validators.domain_receives_mail.cache_clear()


@pytest.mark.parametrize(
    "email, ok",
    [
        ("Priya@Gmail.com", True),
        ("studio@mail-on-a.in", True),  # no MX, but the domain has an address
        ("owner@slow.in", True),  # DNS trouble never blocks a sign-up
        ("sakjsakbkab@skbswj.com", False),  # the domain does not exist
        ("someone@nomail.example", False),
        ("someone@parked.in", False),
    ],
)
def test_deliverable_email(dns_check, email, ok):
    if ok:
        assert validators.deliverable_email(email) == email.lower()
    else:
        with pytest.raises(Exception, match="can't receive mail"):
            validators.deliverable_email(email)


def test_check_is_off_when_disabled(settings):
    settings.EMAIL_DOMAIN_CHECK = False
    assert validators.deliverable_email("a@skbswj.com") == "a@skbswj.com"


@pytest.mark.django_db
def test_signup_refuses_a_domain_that_does_not_exist(api, dns_check):
    response = api.json(
        "post",
        "/api/v1/auth/signup",
        {
            "studio_name": "Lens",
            "full_name": "Priya",
            "email": "priya@skbswj.com",
            "phone": "98765 43210",
            "pincode": "600028",
            "password": PASSWORD,
            "password_confirm": PASSWORD,
        },
    )
    assert response.status_code == 400
    assert "can't receive mail" in response.json()["email"][0]


@pytest.mark.django_db
def test_staff_invite_refuses_a_domain_that_does_not_exist(api, make_studio, dns_check):
    studio, owner = make_studio("alpha")
    api.json("post", "/api/v1/auth/login", {"email": owner.email, "password": PASSWORD})
    bad = api.json("post", "/api/v1/staff", {"full_name": "Ravi", "email": "ravi@skbswj.com"})
    assert bad.status_code == 400
    assert "can't receive mail" in bad.json()["email"][0]
    good = api.json("post", "/api/v1/staff", {"full_name": "Ravi", "email": "ravi@gmail.com"})
    assert good.status_code == 201
    assert User.objects.filter(email="ravi@gmail.com").exists()
