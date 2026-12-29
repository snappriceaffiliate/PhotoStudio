// @vitest-environment jsdom
/** The introduction and how-to videos on the service pages, and the service details on the general home page. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installBrowserMocks, mockApi, renderApp, session } from './harness';

installBrowserMocks();

const routes = () => ({ ...session().routes, 'GET /api/v1/products': { results: [], count: 0, next: null, previous: null } });
let play: ReturnType<typeof vi.fn>;
let pause: ReturnType<typeof vi.fn>;
beforeEach(() => {
  play = vi.fn(async () => undefined);
  pause = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play as () => Promise<void>);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause as () => void);
});

describe('service videos', () => {
  it.each([
    ['/photo-selection', 'Photo Selection', 'photo'],
    ['/album-design', 'Album Design', 'album'],
    ['/products', 'Studio Products', 'products'],
  ])('%s shows its own two videos and loads nothing until play is pressed', async (path, name, file) => {
    mockApi(routes());
    renderApp(path);
    const intro = await screen.findByLabelText<HTMLVideoElement>(`${name} introduction`);
    const howTo = screen.getByLabelText<HTMLVideoElement>(`How to use ${name}`);
    expect(intro.src).toContain(`${file}-intro`);
    expect(howTo.src).toContain(`${file}-howto`);
    for (const video of [intro, howTo]) {
      expect(video.getAttribute('preload')).toBe('none');
      expect(video.controls).toBe(false);
      expect(video.getAttribute('poster')).toBeTruthy();
    }
  });

  it('plays with the normal controls, and pauses the other video', async () => {
    mockApi(routes());
    renderApp('/album-design');
    fireEvent.click(await screen.findByRole('button', { name: /^Play How to use Album Design/ }));
    const howTo = screen.getByLabelText<HTMLVideoElement>('How to use Album Design');
    expect(play).toHaveBeenCalledTimes(1);
    expect(howTo.controls).toBe(true);
    expect(document.activeElement).toBe(howTo);
    expect(screen.queryByRole('button', { name: /^Play How to use/ })).toBeNull();
    fireEvent.play(howTo);
    expect(pause.mock.contexts).toEqual([screen.getByLabelText('Album Design introduction')]);
  });

  it('says so when a video cannot be loaded', async () => {
    mockApi(routes());
    renderApp('/album-design');
    fireEvent.error(await screen.findByLabelText('Album Design introduction'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be played/);
  });
});

describe('general home page', () => {
  it('explains each service, with its introduction and links to its page and how-to video', async () => {
    mockApi(routes());
    renderApp('/');
    const more = within(await screen.findByRole('region', { name: 'More about each service' }));
    const blocks = more.getAllByRole('article');
    expect(blocks).toHaveLength(3);
    [['Photo Selection', '/photo-selection'], ['Album Design', '/album-design'], ['Studio Products', '/products']].forEach(([name, to], i) => {
      const block = within(blocks[i]);
      expect(block.getByRole('heading', { level: 2 }).textContent).toContain(name);
      expect(block.getAllByRole('heading', { level: 3 }).length).toBeGreaterThanOrEqual(4);
      expect(block.getByLabelText(`${name} introduction`).tagName).toBe('VIDEO');
      expect(block.getByRole('link', { name: `Watch how to use ${name}` }).getAttribute('href')).toBe(`${to}#watch`);
    });
  });

  it('starts another page at its top, but goes to the videos when asked for them', async () => {
    const scrollTo = vi.fn();
    const intoView = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    vi.stubGlobal('scrollY', 900);
    Element.prototype.scrollIntoView = intoView;
    mockApi(routes());
    renderApp('/');
    fireEvent.click(await screen.findByRole('link', { name: 'Watch how to use Album Design' }));
    await screen.findByLabelText('How to use Album Design');
    await waitFor(() => expect(intoView.mock.contexts.map((e) => (e as Element).id)).toContain('watch'));
    expect(scrollTo).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('banner')).getAllByRole('link', { name: 'Photo Selection' })[0]);
    await screen.findByLabelText('How to use Photo Selection');
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });
});
