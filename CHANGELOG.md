# Changelog

All new request and response fields are optional. No earlier field, route or runbook was removed.

## 2.7 Colour on the Analyze screen
- The incident header is a navy band. Each tab and section has its own colour and icon, and sources, alerts, changes and evidence levels are colour coded, always with a label.
- Source buttons show the runbook section. The file name appears when the source is opened.
- No feature, address or wording of an answer changed, and the page is no longer than in 2.6.

## 2.6 Less scrolling
- The left menu is narrow, with a label under each icon.
- After an analysis the ticket folds to one line, with Edit ticket and New ticket, and the answer takes the full width. Causes and steps are side by side.

## 2.5 New look and a clearer simulation
- One layout for every screen: side navigation, SD Advisory colours, and the same incident view after an analysis and in the side panel. All tabs, features and addresses are kept.
- Starting a simulation opens the dashboard and shows its progress on every tab, also after a reload. The first sample incident arrives after 1 to 2 seconds plus the AI's answer, then one every 10 to 20 seconds. Before, each wait was 15 to 45 seconds.
- Each of the five sample tickets is used once before any repeats.
- `GET /api/simulate/progress` returns `running`, `created`, `total` and why the last simulation ended. `GET /api/simulate/status` is unchanged.
- The app's own evidence codes, such as T4, no longer appear in summaries and reasoning.
- The Monitoring tab says "Sample data" where it used to say "Connected".

## 2.4 Draft updates and post-incident report
- `POST /api/incidents/{id}/communications` drafts updates for engineers, managers and users. An AI draft with a number that isn't on record, an unconfirmed cause stated as fact, or a fix that isn't recorded is replaced by a template. Nothing is sent.
- `GET /api/incidents/{id}/report` returns the report and a list of what is missing.
- `bridge_update` on P1 incidents is now written from the ticket, not by the AI.
- `PATCH` accepts `fix_summary` and `follow_up_actions`.

## 2.3 Similar past incidents
- `POST`, `GET` and `DELETE /api/past-incidents` manage a CSV import. It is held in memory for one session and is never written to the database.
- `similar_incidents` on each analysis. The made-up sample in `past_incidents.csv` is never used as evidence.

## 2.2 Timeline, alerts and changes
- `POST /api/analyze` accepts `alerts`, `changes` and `sample_data`.
- New fields: `timeline`, `alert_groups`, `changes`, `started`, `mixed_time_zones`, `status_history`.

## 2.1 Evidence
- New fields: `evidence`, `facts`, `hypotheses`, `recommendations`, `impact`, `evidence_level`, `runbook_match`, `confirmed_cause`.
- `PATCH` accepts `hypothesis_id` and `hypothesis_status`.
- The screen and PDF show an evidence level instead of the AI's own confidence score. `confidence_score` and `confidence_band` stay in the API.
- Each runbook topic is searched together with its own steps.
- The page fits a 390 pixel phone.

## Undoing a release
Revert its merge commit on `main`. Render then deploys the earlier code. If a later release is live too, revert the newest first. No data needs to be moved.
