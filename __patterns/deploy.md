---
used-by: Rethunk-Tech/canon
---

# deploy

### canon patterns-deploy-00001

**Rule.** Nothing deploys to Vercel: no `vercel.json`, no read of `VERCEL_URL` and no `@vercel/*` dependency.
**Why.** Platform-specific config and packages bind the app to one host, and on any other the variable is empty.
**Instead of.** A `VERCEL_URL` fallback for the site origin; state the origin in one variable of the app's own.
check: no-vercel
severity: required
