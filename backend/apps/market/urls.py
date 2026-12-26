from django.urls import path

from . import views

urlpatterns = [
    path("products", views.PublicListingsView.as_view(), name="products"),
    path("products/<uuid:pk>", views.PublicListingView.as_view(), name="product"),
    path("products/<uuid:pk>/enquiries", views.EnquiryCreateView.as_view(), name="product-enquiry"),
    path("my-products", views.MyListingsView.as_view(), name="my-products"),
    path("my-products/enquiries", views.MyEnquiriesView.as_view(), name="my-enquiries"),
    path("my-products/<uuid:pk>", views.MyListingView.as_view(), name="my-product"),
    path(
        "my-products/<uuid:pk>/status", views.ListingStatusView.as_view(), name="my-product-status"
    ),
    path(
        "my-products/<uuid:pk>/photos", views.ListingPhotosView.as_view(), name="my-product-photos"
    ),
    path(
        "my-products/<uuid:pk>/photos/<uuid:photo_pk>",
        views.ListingPhotoView.as_view(),
        name="my-product-photo",
    ),
]
