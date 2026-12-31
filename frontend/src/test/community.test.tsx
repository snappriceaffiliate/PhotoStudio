// @vitest-environment jsdom
/** The public community, the studios list, and their sections on the landing page. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { bands } from '../components/Mosaic';
import { ago } from '../community/data';
import { answerConfirm, callsTo, installBrowserMocks, mockApi, owner, press, renderApp, reply, session, typeInto } from './harness';

vi.mock('../compression/compress', async (original) => ({
  ...(await original<object>()),
  compressFile: vi.fn(async () => ({ preview: { blob: new Blob(['x'], { type: 'image/webp' }) } })),
}));

installBrowserMocks();

const C = '/api/v1/community';
const lens = { kind: 'studio', name: 'Lens', place: 'Chennai', slug: 'lens' };
const priya = { kind: 'person', name: 'Priya', place: '', slug: null };
const post = (id: string, more: object = {}) => ({
  id, author: lens, text: `Post ${id}`, created_at: new Date().toISOString(), photos: [], likes: 2, liked: false, comments: 0, mine: false, ...more,
});
const signedOut = { me: null, google: true, test_login: false };
const visitor = { ...signedOut, me: { kind: 'person', name: 'Priya', can_post: true } };
const card = { name: 'Lens', slug: 'lens', place: 'Chennai', starting_price: 45000, services: [], cover: '/c.jpg' };

function open(path: string, community: object, routes: object = {}, user: unknown = null) {
  const calls = mockApi({
    ...session(user).routes, [`GET ${C}/me`]: community, [`GET ${C}/posts`]: { results: [post('1')], next: null },
    [`GET ${C}/studios`]: { total: 1, results: [card] }, ...routes,
  });
  renderApp(path);
  return calls;
}

describe('community', () => {
  it('is open to read, and asks for a sign-in only to join in', async () => {
    const calls = open('/community', signedOut);
    const seen = await screen.findByRole('article', { name: 'Post by Lens' });
    expect(within(seen).getByRole('link', { name: 'See studio' }).getAttribute('href')).toBe('/s/lens');
    fireEvent.click(within(seen).getByRole('button', { name: 'Like, 2 so far' }));
    const dialog = screen.getByRole('dialog', { name: 'Sign in to join in' });
    expect(within(dialog).getByRole('link', { name: 'Continue with Google' }).getAttribute('href')).toBe(`${C}/google/start?next=%2Fcommunity`);
    expect(within(dialog).getByRole('link', { name: 'Log in as a studio' }).getAttribute('href')).toBe('/login');
    expect(calls.some((c) => c.method !== 'GET')).toBe(false);
    expect(within(dialog).queryByText('Try as a test visitor')).toBeNull();
  });

  it('a visitor writes a post, without photos', async () => {
    const calls = open('/community', visitor, { [`POST ${C}/posts`]: () => reply(201, post('2', { author: priya, text: 'Any studio in Ooty?', mine: true })) });
    await screen.findByLabelText('Write a post');
    expect(screen.queryByRole('button', { name: 'Add photos' })).toBeNull();
    typeInto('Write a post', 'Any studio in Ooty?');
    press('Post');
    expect(await screen.findByRole('article', { name: 'Post by Priya' })).toBeTruthy();
    expect((callsTo(calls, 'POST', `${C}/posts`)[0].body as FormData).get('text')).toBe('Any studio in Ooty?');
  });

  it('a studio adds photos; one without a live page is sent to publish it', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    const studio = { ...signedOut, me: { kind: 'studio', name: 'Lens and Light', can_post: true } };
    const calls = open('/community', studio, { [`POST ${C}/posts`]: () => reply(201, post('2')) }, owner);
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    fireEvent.change(await screen.findByLabelText('Choose photos for the post'), { target: { files: Array(7).fill(file) } });
    expect(await screen.findByText('A post can have 6 photos.')).toBeTruthy();
    press('Post');
    await waitFor(() => expect((callsTo(calls, 'POST', `${C}/posts`)[0].body as FormData).getAll('photos')).toHaveLength(6));
  });

  it('a studio without a live page is sent to publish it', async () => {
    open('/community', { ...signedOut, me: { kind: 'studio', name: 'Lens', can_post: false } }, {}, owner);
    expect((await screen.findByRole('link', { name: 'Go to my page' })).getAttribute('href')).toBe('/settings/page');
  });

  it('likes, comments, reports and deletes', async () => {
    const calls = open('/community', visitor, {
      [`GET ${C}/posts`]: { results: [post('1'), post('2', { author: priya, mine: true })], next: null },
      [`PUT ${C}/posts/1/like`]: { liked: true, likes: 3 },
      [`GET ${C}/posts/1/comments`]: { results: [] },
      [`POST ${C}/posts/1/comments`]: () => reply(201, { id: 'c1', author: priya, text: 'Lovely', created_at: new Date().toISOString(), mine: true, can_delete: true }),
      [`DELETE ${C}/comments/c1`]: () => reply(204),
      [`POST ${C}/reports`]: () => reply(201, { sent: true }),
      [`DELETE ${C}/posts/2`]: () => reply(204),
    });
    const theirs = within(await screen.findByRole('article', { name: 'Post by Lens' }));
    await screen.findByLabelText('Write a post');
    fireEvent.click(theirs.getByRole('button', { name: 'Like, 2 so far' }));
    expect((await theirs.findByRole('button', { name: 'Like, 3 so far' })).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(theirs.getByRole('button', { name: 'Comment' }));
    fireEvent.change(await theirs.findByLabelText('Write a comment'), { target: { value: 'Lovely' } });
    fireEvent.submit(theirs.getByLabelText('Write a comment'));
    expect(await theirs.findByText('Lovely')).toBeTruthy();
    expect(theirs.getByRole('button', { name: '1 comment' })).toBeTruthy();
    fireEvent.click(theirs.getByRole('button', { name: 'Delete comment by Priya' }));
    await waitFor(() => expect(theirs.queryByText('Lovely')).toBeNull());
    fireEvent.click(theirs.getByRole('button', { name: 'Report' }));
    await answerConfirm('Report');
    expect(await theirs.findByText('Reported. PickSnap will check it.')).toBeTruthy();
    expect(callsTo(calls, 'POST', `${C}/reports`)[0].body).toEqual({ post: '1' });
    fireEvent.click(within(screen.getByRole('article', { name: 'Post by Priya' })).getByRole('button', { name: 'Delete' }));
    await answerConfirm('Delete post');
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Post by Priya' })).toBeNull());
  });

  it('loads older posts, and says why a sign-in failed', async () => {
    open('/community?login=failed', signedOut, {
      [`GET ${C}/posts`]: (c: { query: string }) => (c.query.includes('before=') ? { results: [post('old')], next: null } : { results: [post('1')], next: 'x_1' }),
    });
    expect(await screen.findByText('Google sign-in did not finish. Try again.')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Show older posts' }));
    expect(await screen.findByText('Post old')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show older posts' })).toBeNull();
  });

  it('one post has its own address, and a removed one says so', async () => {
    open('/community/1', signedOut, { [`GET ${C}/posts/1`]: post('1'), [`GET ${C}/posts/1/comments`]: { results: [] } });
    expect(await screen.findByText('Post 1')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Sign in to comment' })).toBeTruthy();
  });
  it('a removed post says so', async () => {
    open('/community/9', signedOut);
    expect(await screen.findByText('This post is no longer here.')).toBeTruthy();
  });
});

describe('studios', () => {
  it('lists studios and searches', async () => {
    const calls = open('/studios', signedOut);
    expect((await screen.findByRole('link', { name: /Lens/ })).getAttribute('href')).toBe('/s/lens');
    expect(screen.getByText('From ₹45,000')).toBeTruthy();
    typeInto('City or studio name', 'Ooty');
    await waitFor(() => expect(calls.some((c) => c.query === 'q=Ooty')).toBe(true));
  });

  it('the landing page shows top studios and new posts, and hides both when there are none', async () => {
    open('/', signedOut);
    expect(within(await screen.findByRole('region', { name: 'Our top studios' })).getByRole('img', { name: 'Work by Lens' })).toBeTruthy();
    expect(within(await screen.findByRole('region', { name: 'New in the community' })).getByRole('link', { name: /Post 1/ }).getAttribute('href')).toBe('/community/1');
  });
  it('the landing page hides both when there are none', async () => {
    open('/', signedOut, { [`GET ${C}/posts`]: { results: [], next: null }, [`GET ${C}/studios`]: { total: 0, results: [] } });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('Our top studios')).toBeNull();
    expect(screen.queryByText('New in the community')).toBeNull();
  });
});

describe('helpers', () => {
  it('photo bands use every photo once and never leave one alone', () => {
    for (let n = 1; n <= 24; n++) {
      const photos = Array.from({ length: n }, (_, i) => ({ url: String(i), width: i % 3 ? 3 : 2, height: 2 }));
      const out = bands(photos);
      expect(out.flatMap((b) => b.photos)).toEqual(photos);
      if (n > 1) expect(Math.min(...out.map((b) => b.photos.length))).toBeGreaterThan(1);
    }
    expect(bands(Array(3).fill({ url: 'x', width: 2, height: 3 }))[0].kind).toBe('row'); // three portraits
  });
  it('says how long ago', () => {
    const now = Date.parse('2026-12-31T12:00:00Z');
    expect(['2026-12-31T11:59:50Z', '2026-12-31T11:00:00Z', '2026-12-30T11:00:00Z', '2026-12-28T11:00:00Z'].map((t) => ago(t, now)))
      .toEqual(['just now', '1 hour ago', 'yesterday', '3 days ago']);
  });
});
