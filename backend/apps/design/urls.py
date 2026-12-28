from django.urls import path

from . import views

urlpatterns = [
    path("designs", views.DesignsView.as_view(), name="designs"),
    path("designs/<uuid:pk>", views.DesignView.as_view(), name="design"),
    path("designs/<uuid:pk>/edited", views.EditedPageView.as_view(), name="design-edited"),
    path("designs/<uuid:pk>/share", views.ShareView.as_view(), name="design-share"),
    path("designs/<uuid:pk>/previews", views.PreviewView.as_view(), name="design-previews"),
    path("design-templates", views.TemplatesView.as_view(), name="design-templates"),
    path("design-templates/<uuid:pk>", views.TemplateView.as_view(), name="design-template"),
    path("design-art", views.ArtView.as_view(), name="design-art"),
    path("design-looks", views.LooksView.as_view(), name="design-looks"),
    path("design-looks/<uuid:pk>", views.LookView.as_view(), name="design-look"),
    path("album-preview/<str:token>", views.ClientAlbumView.as_view(), name="album-preview"),
]
