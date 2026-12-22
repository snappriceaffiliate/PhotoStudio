from django.core.mail import send_mail
from procrastinate.contrib.django import app


@app.task(name="notifications.send_email", retry=5)
def send_email(to: str, subject: str, body: str, html: str | None = None) -> None:
    """Send one email: plain text, plus an HTML version when given.

    Retried with backoff if the mail service is down. `html` is optional so jobs queued
    before it existed still run.
    """
    send_mail(subject, body, None, [to], html_message=html)
