# Hosting on Render and Neon

`render.yaml` describes the web service. The database is a separate Neon Postgres project.

1. Neon: create a project in Singapore and copy its connection string (it starts with `postgresql://`).
2. Render: New > Blueprint, connect this repository, choose the branch that contains `render.yaml`, and paste the string as `DATABASE_URL`.
3. Open the `onrender.com` address and register the school.

Tables are created automatically at first start. Treat `DATABASE_URL` as a password.

Before real use: move Render to a paid plan so it does not sleep, and choose a Neon plan with a longer restore window (free keeps 6 hours).
Confirm that `TRUST_PROXY` matches Render's proxy count; 3 comes from community reports, not Render's documentation.
