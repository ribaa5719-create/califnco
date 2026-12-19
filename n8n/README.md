# Califnco Instagram content automation

The workflow exports in this directory are importable starter workflows. They
are inactive by default and have not been run against a Meta account or a live
Google Sheet. The generation and publishing schedules run once daily at 09:00
in the n8n instance timezone after activation. No post is published by this
repository until an operator configures the credentials and changes a row to
`approved`.

## Google Sheet

Create two tabs. `instagram-content-sheet-template.csv` is the header row for the
`Content` tab.

### `Content`

Add these column headers (keep `post_id` unique):

`post_id`, `product_id`, `product_name`, `product_description`, `retail_price`,
`scheduled_at`, `generate_at`, `content_status`, `caption`, `hashtags`, `cta`,
`visual_prompt`, `image_url`, `instagram_creation_id`, `instagram_media_id`,
`published_at`, `last_error`

Set `content_status` to `queued_for_generation` to generate a draft. Review the
caption and public image URL in the sheet, then set the row to `approved` and
provide a future `scheduled_at`. Set it to `rejected` to keep it from publishing.
The publish workflow only selects rows explicitly marked `approved` whose
scheduled time has arrived. Enter both schedule fields as ISO 8601 date/time
values with an explicit timezone (prefer UTC).

### `ErrorLog`

Add `timestamp`, `workflow`, `execution_id`, `failed_node`, and `message` columns.
The separate error workflow appends execution failures here. Correct the cause,
then set a generation row back to `queued_for_generation` or a publishing row
back to `approved` to retry it.

## Configure n8n

1. Import `instagram-generate-preview.json`, `instagram-publish-approved.json`,
   and `instagram-error-log.json` into your n8n instance.
2. Select your Google Sheets OAuth2 credential on the Sheets nodes and replace
   the spreadsheet ID and tab names in the imported workflow nodes.
3. Configure the `Gemini API` HTTP Header Auth credential with header
   `x-goog-api-key`; keep its value in n8n Credentials, not in this repository.
4. Configure an `Image Generation API` HTTP Header Auth credential with the
   provider's required authorization header. Set `IMAGE_GENERATION_API_URL` in
   the n8n runtime to an endpoint that accepts `{"prompt":"..."}` and returns a
   public HTTPS image URL as `image_url` or `data[0].url`. Adjust the request and
   response adapter nodes if your provider has a different API contract. Public
   images should be hosted on Cloudinary or another stable HTTPS host.
5. In n8n, set `GEMINI_TEXT_MODEL` to an enabled Gemini text model,
   `META_GRAPH_API_VERSION` to a currently supported Graph API version, and
   `META_IG_USER_ID` to the authorized Instagram professional account ID.
6. Configure a `Meta Graph API` HTTP Header Auth credential with
   `Authorization: Bearer <authorized-token>`. Use a token with the required
   Instagram publishing permissions and connected Page/account. Never put the
   token in sheet cells or workflow expressions.
7. Set the error workflow as the error workflow in the settings of both
   scheduled workflows. Confirm the provider, Sheet, account permissions, and
   API version with non-production test content before activating either
   schedule.

The generation workflow includes a manual trigger that creates a
`pending_review` draft; it does not publish. The publishing workflow's manual
trigger is a dry run: it reads the Sheet and reports due approved post IDs
without calling Meta or changing the Sheet. Use the schedule trigger only after
the Meta account and token are configured and a human has approved the row.

The generation workflow writes drafts as `pending_review`; it does not change
that status to `approved`. The publishing workflow creates an Instagram media
container, checks that Meta reports it as `FINISHED`, marks the sheet row
`publishing` before making the publish call, then calls the official
`/{ig-user-id}/media_publish` endpoint. A failed API response stops execution;
the workflow does not write `published` unless the publish request succeeds.
Rows in `publishing` are intentionally not retried automatically: check the
Instagram account and n8n execution first, then set the row back to `approved`
only if Meta confirms that no post was created. This avoids duplicate
publication after an ambiguous network failure.
Because Meta credentials, permissions, the Sheet ID, and the image provider
account are not available in this repository, end-to-end publishing is not
claimed or tested.
