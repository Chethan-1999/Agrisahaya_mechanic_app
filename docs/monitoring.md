# Monitoring

The `health` Cloud Function answers `200 {"status":"ok"}` when Firestore and Auth both respond, and
`503 {"status":"error"}` when either does not. If Cloud Functions itself is down, the URL fails too.

- Production: `https://asia-south1-agrisahay-mechanic-app.cloudfunctions.net/health`
- Local: `http://localhost:5001/agrisahay-mechanic-app/asia-south1/health`

The response doesn't say which service failed. The function's logs do: look for `Health check failed`.

## Email when the system goes down

Point an uptime monitor **outside Google Cloud** (UptimeRobot, Better Stack or similar) at the production URL, checking
every 5 minutes and emailing at least two people. It has to be outside because disabled billing stops every function,
and alerts that run in the same project may stop with it.

## Email when a single function fails

`health` doesn't exercise individual features. For those, create a log alert in the Google Cloud Logs Explorer:

```
resource.type="cloud_run_revision" AND severity>=ERROR
```

Also set a budget alert in Google Cloud Billing.
