import { OAuth2Client } from 'google-auth-library';

// Returns null until a Google client ID is set.
export function googleSignIn(clientId = process.env.GOOGLE_CLIENT_ID) {
  if (!clientId) return null;
  const client = new OAuth2Client(clientId);
  return {
    clientId,
    // Checks Google's signature, the expiry and that the token was made for this app.
    verify: async (idToken) => (await client.verifyIdToken({ idToken, audience: clientId })).getPayload(),
  };
}
