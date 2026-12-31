from django.urls import path

from . import views

urlpatterns = [
    path("me", views.MeView.as_view(), name="community-me"),
    path("logout", views.LogoutView.as_view(), name="community-logout"),
    path("test-login", views.TestLoginView.as_view(), name="community-test-login"),
    path("google/start", views.GoogleStartView.as_view(), name="community-google-start"),
    path("google/callback", views.GoogleCallbackView.as_view(), name="community-google-callback"),
    path("posts", views.PostsView.as_view(), name="community-posts"),
    path("posts/<uuid:pk>", views.PostView.as_view(), name="community-post"),
    path("posts/<uuid:pk>/like", views.LikeView.as_view(), name="community-like"),
    path("posts/<uuid:pk>/comments", views.CommentsView.as_view(), name="community-comments"),
    path("comments/<uuid:pk>", views.CommentView.as_view(), name="community-comment"),
    path("reports", views.ReportView.as_view(), name="community-reports"),
    path("studios", views.StudiosView.as_view(), name="community-studios"),
]
