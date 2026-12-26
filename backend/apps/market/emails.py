"""Emails about products: to PickSnap when one needs approval, and to the seller."""

from django.conf import settings

from apps.accounts.models import User
from apps.notifications.emails import CONTACT_EMAIL, _compose, _queue

from .models import Enquiry, Listing


def _seller_addresses(listing: Listing) -> list[str]:
    owner = User.objects.filter(
        studio_id=listing.studio_id, role=User.Role.OWNER, is_active=True
    ).first()
    return [listing.studio.contact_email or owner.email] if owner else []


def review_needed_email(listing: Listing) -> None:
    subject = f"Product to approve: {listing.title}"
    body = _compose(
        subject,
        eyebrow="Studio Products",
        heading="A product is waiting for approval",
        details=[
            ("Product", listing.title),
            ("Seller", f"{listing.studio.name} ({listing.studio.get_kind_display()})"),
            ("City", listing.city),
        ],
        button=("Review it", f"{settings.APP_URL}/admin/market/listing/{listing.pk}/change/"),
    )
    _queue(CONTACT_EMAIL, subject, body)


def reviewed_email(listing: Listing) -> None:
    live = listing.status == Listing.Status.LIVE
    subject = f"{listing.title} is live" if live else f"Changes needed: {listing.title}"
    body = _compose(
        subject,
        eyebrow="Studio Products",
        heading="Your product is live" if live else "Your product needs a change",
        paragraphs=[
            f"Buyers can now find {listing.title} on PickSnap. We will email you when someone asks about it."
            if live
            else f"We could not approve {listing.title} yet. Make the change below, then send it again."
        ],
        details=[]
        if live or not listing.review_note
        else [("What to change", listing.review_note)],
        button=(
            ("See it on PickSnap", f"{settings.APP_URL}/products/{listing.pk}")
            if live
            else ("Edit the product", f"{settings.APP_URL}/my-products/{listing.pk}")
        ),
    )
    for to in _seller_addresses(listing):
        _queue(to, subject, body)


def enquiry_email(listing: Listing, enquiry: Enquiry) -> None:
    rent = enquiry.kind == Enquiry.Kind.RENT
    subject = f"{enquiry.name} wants to {'rent' if rent else 'buy'} {listing.title}"
    details = [("Name", enquiry.name), ("WhatsApp", f"+{enquiry.phone}")]
    if rent:
        details.append(("Dates", f"{enquiry.from_date:%d %b %Y} to {enquiry.to_date:%d %b %Y}"))
    if enquiry.message:
        details.append(("Message", enquiry.message))
    body = _compose(
        subject,
        eyebrow="Studio Products",
        heading="Someone is interested in your product",
        paragraphs=[f"You have a new enquiry about {listing.title}."],
        details=details,
        button=("Reply on WhatsApp", f"https://wa.me/{enquiry.phone}"),
    )
    for to in _seller_addresses(listing):
        _queue(to, subject, body)
