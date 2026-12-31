# Community and Top studios

Public screens, open without a login:

- `/community`: posts by studios and visitors. `/community/<id>` is one post.
- `/studios`: every studio with a live page, with search by city or name.
- The landing page shows "Our top studios" (up to 8) and the three newest posts.

## Who can do what

| | Read | Like, comment, report | Post words | Post photos |
|---|---|---|---|---|
| Anyone | yes | no | no | no |
| Visitor signed in with Google | yes | yes | yes | no |
| Studio with a live page, a running plan and a confirmed email | yes | yes | yes | up to 6 |

A studio uses its normal PickSnap login. A studio whose page is taken down or whose plan has
lapsed disappears from the list, and its posts and comments are hidden until it is back.
Writers delete their own posts and comments; the writer of a post can also delete comments
under it. Visitors can delete their whole account on `/community`.

## Google sign-in for visitors

Without the two settings below, the Google button is hidden. To turn it on:

1. In Google Cloud Console, open Google Auth Platform, set the app name to PickSnap and the
   audience to External, then publish the app (otherwise only listed test users can sign in).
2. Create a client of type "Web application" with this authorised redirect URI:
   `https://picksnap.in/api/v1/community/google/callback`. For a computer running PickSnap
   locally, add the same path on its own address (its `APP_URL`).
3. Put the client ID and secret in the environment file on the server, never in the repo:
   `GOOGLE_LOGIN_CLIENT_ID` and `GOOGLE_LOGIN_CLIENT_SECRET`. Then restart.

We ask Google only for the name and email. The email is stored but never shown. With
`DJANGO_DEBUG=true`, "Try as a test visitor" signs in without Google; it does not exist in
production.

## Keeping it clean

In the admin, under Community:

- **Posts** and **Comments** list the most reported first. Tick *Hidden* to remove one, or
  *Approved* if it is fine (reports then no longer hide it).
- Reports from three different people hide an item until it is checked. contact@picksnap.in
  gets an email at the first report and when an item is hidden.
- **Members**: tick *Blocked* to stop a visitor and hide everything they wrote.

Limits per studio or visitor: 10 posts a day, 120 comments and likes an hour, 30 reports a day.

## Choosing Top studios

Admin › Showcase › Studio pages: tick *Featured*. Featured studios come first, then those
with the most likes on their posts, then the most recently updated pages.
