# bpmsparring.com — checked state and exact go-live steps (2026-12-11)

No DNS change, push or deploy was made in this pass.

## Checked
- Domain per Gwen's inventory (supplied in task): bpmsparring.com on Spaceship, expires 24 Nov 2027.
- Existing repo hosting config: Firebase App Hosting config present (`apphosting.yaml`); Next.js app, Firebase auth/Firestore client code and Genkit dependency present. That is the natural home for the exhaustive product — not a static rewrite.
- Public DNS/site: INCONCLUSIVE from this VM. The local resolver returned 198.18.x.x proxy-range addresses for apex and www, which are not trustworthy public DNS answers, so no claim is made about current A/CNAME/NS records or whether a site is live. Check in Spaceship DNS panel (or a public resolver outside this VM) before changing anything.

## Blocker before integration
The cloned repo content failed an execution-risk check in this environment, so it was read as text only: not installed, built, run or edited. Gwen's explicit go-ahead is needed to process/build that clone here, or the integration can be done on her own machine/Antigravity from this prototype.

## Exact remaining steps (after that go-ahead)
1. Port `app.js` logic into the Next.js app as a new mode (e.g. `src/hooks/use-system-audio-beats.ts` + a mode toggle in the session component), reusing the existing hand tracker, punch map, shell, auth and about page. Keep preset tracks as the no-permission fallback.
2. Build and fix errors honestly; run typecheck separately rather than relying on a green build alone.
3. Real Chrome test: camera, tab audio with the share-audio tick, mic, file, permission denial, low-impact.
4. Push a branch to evecount/BPMsparring (Gwen approves), merge, deploy via the existing Firebase App Hosting backend (or create one connected to that repo if none is active — verify in Firebase console first).
5. In Firebase App Hosting, add custom domains bpmsparring.com and www.bpmsparring.com; Firebase will issue the exact DNS records to add.
6. In Spaceship DNS, add exactly those records (typically A records for apex and CNAME for www, plus any TXT verification Firebase shows — use the console's values, not values from memory). Remove conflicting parking A/CNAME records only.
7. Wait for Firebase domain status = Connected and certificate provisioned, then verify https://bpmsparring.com in a real browser: build stamp, camera prompt, tab-audio flow. HTTPS is mandatory for camera/display capture.
