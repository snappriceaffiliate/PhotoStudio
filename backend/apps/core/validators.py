"""Input checks shared by serializers."""

import functools
import unicodedata

import dns.exception
import dns.resolver
from django.conf import settings
from rest_framework import serializers

# Not allowed in uploaded paths: they are unsafe in the copy scripts or cannot exist in
# Windows file names, so a path containing them could never match a file on disk anyway.
PATH_FORBIDDEN = set('|*?"<>')


def has_control_chars(value: str) -> bool:
    return any(unicodedata.category(ch) == "Cc" for ch in value)


def single_line(value: str) -> str:
    """For names and titles: no line breaks or other control characters."""
    if has_control_chars(value):
        raise serializers.ValidationError("Use plain text on one line.")
    return value


def safe_relative_path(value: str) -> str:
    if has_control_chars(value) or PATH_FORBIDDEN & set(value):
        raise serializers.ValidationError(
            'File and folder names cannot contain line breaks or any of | * ? " < >.'
        )
    return value


def pincode(value: str) -> str:
    """An Indian PIN code: six digits, not starting with 0. Spaces are ignored."""
    value = value.replace(" ", "").strip()
    if not (len(value) == 6 and value.isdigit() and value[0] != "0"):
        raise serializers.ValidationError("Enter a 6-digit PIN code, for example 600028.")
    return value


def whatsapp_number(value: str) -> str:
    """A phone number as WhatsApp links need it: country code and number, digits only.

    Without a + (or 00) the number is read as an Indian mobile, typed any usual way
    (98765 43210, 098765 43210, 91 98765 43210). Other countries need their + code.
    """
    raw = value.strip().lstrip("( ")
    digits = "".join(ch for ch in raw if ch.isdigit())
    international = raw.startswith("+") or raw.startswith("00")
    if raw.startswith("00"):
        digits = digits[2:]
    if not international:
        if len(digits) == 11 and digits.startswith("0"):
            digits = digits[1:]
        if len(digits) == 12 and digits.startswith("91"):
            digits = digits[2:]
        if not (len(digits) == 10 and digits[0] in "6789"):
            raise serializers.ValidationError(
                "Enter a 10-digit Indian mobile number, or add the + country code for other countries."
            )
        return "91" + digits
    if not 8 <= len(digits) <= 15 or digits.startswith("0"):
        raise serializers.ValidationError(
            "Enter the number with its country code, for example +44 7700 900123."
        )
    return digits


EMAIL_DOMAIN_MESSAGE = (
    "This email address can't receive mail. Please check the spelling after the @."
)


@functools.lru_cache(maxsize=2048)
def domain_receives_mail(domain: str) -> bool:
    """Whether mail can be delivered to this domain, judged from DNS.

    False only when DNS says so: the domain does not exist, it publishes a "null MX"
    (RFC 7505: accepts no mail), or it has neither an MX record nor an address to fall
    back to. If DNS cannot be reached or is slow the answer is True, so a network hiccup
    never stops someone signing up with a good address.
    """
    resolver = dns.resolver.Resolver()
    resolver.lifetime = 3.0
    try:
        answer = resolver.resolve(domain, "MX")
        hosts = {str(r.exchange).rstrip(".") for r in answer}
        return hosts != {""}  # a lone "0 ." record means: this domain takes no mail
    except dns.resolver.NXDOMAIN:
        return False
    except dns.resolver.NoAnswer:
        pass  # no MX: mail goes to the domain's own address, if it has one
    except dns.exception.DNSException:
        return True
    for rtype in ("A", "AAAA"):
        try:
            resolver.resolve(domain, rtype)
            return True
        except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
            continue
        except dns.exception.DNSException:
            return True
    return False


def deliverable_email(value: str) -> str:
    """For email fields: lower-case the address and check its domain can receive mail.

    Use after EmailField's own format check. It cannot tell whether the mailbox itself
    exists (anything@gmail.com passes); only a confirmation email can.
    """
    value = value.strip().lower()
    if value and settings.EMAIL_DOMAIN_CHECK:
        domain = value.rpartition("@")[2].rstrip(".")
        try:
            domain = domain.encode("idna").decode("ascii")
        except UnicodeError:
            raise serializers.ValidationError(EMAIL_DOMAIN_MESSAGE) from None
        if not domain_receives_mail(domain):
            raise serializers.ValidationError(EMAIL_DOMAIN_MESSAGE)
    return value
