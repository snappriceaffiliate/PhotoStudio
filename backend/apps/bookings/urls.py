from django.urls import path

from . import views

urlpatterns = [
    path("bookings", views.BookingsView.as_view(), name="bookings"),
    path("bookings/reminders", views.PaymentRemindersView.as_view(), name="payment-reminders"),
    path(
        "bookings/<uuid:pk>/reminders",
        views.BookingRemindedView.as_view(),
        name="booking-reminders",
    ),
    path("studio/payments", views.PaymentSettingsView.as_view(), name="payment-settings"),
    path("bookings/<uuid:pk>", views.BookingView.as_view(), name="booking"),
    path("bookings/<uuid:pk>/plan", views.PlanView.as_view(), name="booking-plan"),
    path("bookings/<uuid:pk>/payments", views.PaymentsView.as_view(), name="booking-payments"),
    path(
        "bookings/<uuid:pk>/payments/<uuid:payment_id>/cancel",
        views.PaymentCancelView.as_view(),
        name="booking-payment-cancel",
    ),
    path("bookings/<uuid:pk>/event", views.BookingEventView.as_view(), name="booking-event"),
]
