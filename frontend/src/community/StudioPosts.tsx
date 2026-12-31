import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useCommunity, type Feed, type Post } from './data';
import { PostCard } from './PostCard';
import { SignIn } from './SignIn';
import './community.css';

/** The studio's latest community posts, on its own page. Shows nothing when there are none. */
export function StudioPosts({ slug, name }: { slug: string; name: string }) {
  const [posts, setPosts] = useState<Post[]>([]);
  useEffect(() => {
    api<Feed>(`/community/posts?studio=${encodeURIComponent(slug)}`).then((f) => setPosts(f.results.slice(0, 3))).catch(() => undefined);
  }, [slug]);
  return posts.length ? <Latest name={name} posts={posts} setPosts={setPosts} /> : null;
}

function Latest({ name, posts, setPosts }: { name: string; posts: Post[]; setPosts: (change: (p: Post[]) => Post[]) => void }) {
  const { community, setCommunity } = useCommunity();
  const [signIn, setSignIn] = useState(false);
  return (
    <section className="sp-posts" aria-labelledby="posts-title">
      <h2 id="posts-title">Latest from {name}</h2>
      <div className="co-feed">
        {posts.map((p) => (
          <PostCard key={p.id} post={p} community={community} onSignIn={() => setSignIn(true)}
            onChange={(next) => setPosts((all) => all.map((x) => (x.id === next.id ? next : x)))}
            onGone={(id) => setPosts((all) => all.filter((x) => x.id !== id))} />
        ))}
      </div>
      {signIn && community && <SignIn community={community} onClose={() => setSignIn(false)} onDone={(c) => { setCommunity(c); setSignIn(false); }} />}
    </section>
  );
}
