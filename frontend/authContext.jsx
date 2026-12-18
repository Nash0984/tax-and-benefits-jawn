import React, { createContext, useContext, useEffect, useState } from 'react';

const AuthContext = createContext({
  isLoaded: false,
  isSignedIn: false,
  userId: null,
  sessionId: null,
  user: null,
  signOut: async () => {},
});

async function postJson(path) {
  await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  }).catch(() => {});
}

export async function performSignOut({ redirectUrl = '/' } = {}) {
  await postJson('/api/entry/signout');
  await postJson('/auth/oidc/logout');
  window.location.replace(redirectUrl);
}

export function AuthProvider({ children }) {
  const [state, setState] = useState({
    isLoaded: false,
    isSignedIn: false,
    userId: null,
    sessionId: null,
    user: null,
  });

  useEffect(() => {
    let active = true;
    fetch('/api/auth/oidc/session', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        const signedIn = Boolean(data?.signedIn && data?.userId);
        setState({
          isLoaded: true,
          isSignedIn: signedIn,
          userId: signedIn ? data.userId : null,
          sessionId: signedIn ? data.userId : null,
          user: signedIn ? {
            id: data.userId,
            fullName: data.name || data.email || 'Signed-in account',
            primaryEmailAddress: data.email ? { emailAddress: data.email } : null,
          } : null,
        });
      })
      .catch(() => {
        if (active) setState({ isLoaded: true, isSignedIn: false, userId: null, sessionId: null, user: null });
      });
    return () => { active = false; };
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, signOut: performSignOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const { isLoaded, isSignedIn, userId, sessionId } = useContext(AuthContext);
  return { isLoaded, isSignedIn, userId, sessionId };
}

export function useUser() {
  const { isLoaded, isSignedIn, user } = useContext(AuthContext);
  return { isLoaded, isSignedIn, user };
}

export function useClerk() {
  const { signOut } = useContext(AuthContext);
  return { signOut };
}
