from django.urls import path

from . import views

urlpatterns = [
    path("studio/page", views.PageView.as_view(), name="studio-page"),
    path("studio/page/published", views.PublishView.as_view(), name="studio-page-published"),
    path("studio/page/photos", views.PagePhotosView.as_view(), name="studio-page-photos"),
    path("studio/page/photos/<uuid:pk>", views.PagePhotoView.as_view(), name="studio-page-photo"),
    path("public/studios/<slug:slug>", views.PublicPageView.as_view(), name="public-page"),
    path(
        "public/studios/<slug:slug>/preview.jpg",
        views.PreviewImageView.as_view(),
        name="public-page-preview",
    ),
    path(
        "public/studios/<slug:slug>/enquiries", views.EnquiryView.as_view(), name="public-enquiry"
    ),
]
