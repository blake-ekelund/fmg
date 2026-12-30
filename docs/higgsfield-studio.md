# Higgsfield in the FMG Image Library

Open [Marketing → Image Library](https://app.fragrancemarketinggroup.com/marketing/assets) and choose **Higgsfield**. Owners and admins can connect an FMG account. Owners, admins and marketing staff can also connect their own account. An individual key takes priority even when its daily limit has been reached.

1. Choose **FMG shared → Connect** for a team account, or **My connection → Connect** for individual use. Obtain a key ID and secret from the [Higgsfield API console](https://console.higgsfield.ai). Use a dedicated key for FMG so other apps can keep their own keys. Enter the pair only in FMG's connection form.
2. Set a daily limit. **Verify and connect** requests an upload ticket. The check sends no reference photos and does not test the model or the account balance.
3. Choose one or two approved JPEG, PNG or WebP references. Search by SKU or name. Include the scene, lighting and brand guidance in the prompt and choose the desired crop.
4. **Generate with Higgsfield** sends the selected photos and instructions to [Muse Image 2.0 Edit](https://docs.higgsfield.ai/docs/models/muse-image-2-0/edit) for one 1K output. Each accepted request uses one daily slot even if it fails. Limits reset at midnight UTC. Provider charges may apply before approval.
5. Check label text, colors, proportions and packaging. **Save to Image Library** uses the existing upload flow. It saves a new file under Higgsfield with rep sharing off or reuses the existing copy of an identical image. Saved files are accessible to anyone with the file link. There is no automatic product assignment or publication.

## Recovery

Reopen Higgsfield to resume an unfinished request. FMG persists the exact submission and reuses its [idempotency key](https://docs.higgsfield.ai/docs/concepts/idempotency) on retry. If a submission cannot be confirmed within 30 minutes, check Higgsfield history before starting again. Save a preview before the provider link expires. Discard stops tracking and clears the saved payload. It cannot reverse charges. Replacing or disconnecting a key will interrupt pending requests. Revoke a compromised key at Higgsfield too.

## Deployment

Use the higgsfield_studio migration and an independent 32-byte random secret encoded as 64 hex characters in the server-only HIGGSFIELD_VAULT_KEY environment variable. Keep the same secret across deployments. The browser cannot read the connection and request tables. Only the authenticated server route accesses them. An encryption key change requires re-encryption or reconnecting all accounts. Keep API credentials, signed links and prompts out of logs.
