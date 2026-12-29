from django.urls import path

from . import home, views

urlpatterns = [
    path("studio/home", home.HomeView.as_view(), name="studio-home"),
    path("studio/profile", views.StudioProfileView.as_view(), name="studio-profile"),
    path("studio/branding", views.BrandingView.as_view(), name="studio-branding"),
    path("studio/branding/logo", views.BrandingLogoView.as_view(), name="studio-branding-logo"),
]
