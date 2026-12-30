# FMG AI Images and Higgsfield

Open [Marketing → AI Images](https://app.fragrancemarketinggroup.com/marketing/ai-images) and choose **Open Higgsfield**. You can also start in the Image Library by selecting one or two photos and choosing **Higgsfield**. Owners and admins can connect an FMG account. Owners, admins and marketing staff can also connect their own account. An individual key takes priority even when its daily limit has been reached.

1. Choose **FMG shared → Connect** for a team account, or **My connection → Connect** for individual use. Obtain a key ID and secret from the [Higgsfield API console](https://console.higgsfield.ai). Use a dedicated key for FMG so other apps can keep their own keys. Enter the pair only in FMG's connection form.
2. Set a daily limit. **Verify and connect** requests an upload ticket. The check sends no reference photos and does not test the model or the account balance.
3. Choose one or two approved JPEG, PNG or WebP references. Search by SKU or name. Include the scene, lighting and brand guidance in the prompt and choose the desired crop.
4. **Generate with Higgsfield** sends the selected photos and instructions to [Muse Image 2.0 Edit](https://docs.higgsfield.ai/docs/models/muse-image-2-0/edit) for one 1K output. Each accepted request uses one daily slot even if it fails. Limits reset at midnight UTC. Provider charges may apply before approval.
5. Wait until FMG submits the request. FMG saves the completed photo to **AI Images** automatically, including when you leave after submission. Shared results are visible to FMG owners, admins and marketing staff. Personal results are visible only to the creator until moved. You can use the title field to name an image before generation. The first reference supplies the default.
6. To keep a result separate, simply leave it in AI Images. To use it elsewhere, open its preview, check the artwork, then choose **Move to Image Library** and **Confirm move**. A new file appears in the Higgsfield folder with rep sharing off. Anyone with the ordinary file link can view it. Identical files reuse their original location and sharing settings. A move does not publish a product or change a listing.

## Recovery

Reopen Higgsfield to resume an unfinished request. FMG persists the exact submission and reuses its [idempotency key](https://docs.higgsfield.ai/docs/concepts/idempotency) on retry. If a submission cannot be confirmed within 30 minutes, check Higgsfield history before starting again. The scheduled collector checks previously submitted jobs every five minutes for up to 48 hours. It cannot start a generation or move an image. Reopen the studio to retry if the job has not arrived. Discard stops tracking and clears the saved payload. It cannot reverse charges. Replacing or disconnecting a key will interrupt pending requests. Revoke a compromised key at Higgsfield too.

## Deployment

Apply the higgsfield_studio and ai_image_library migrations. Create a private higgsfield-images bucket for JPEG files up to 6 MB, accessible only to the server. Configure the scheduler with CRON_SECRET. Use the existing server storage client and an independent 32-byte random secret encoded as 64 hex characters in the server-only HIGGSFIELD_VAULT_KEY environment variable. Keep the same secret across deployments. The browser cannot read the connection and request tables. Only the authenticated server route accesses them. An encryption key change requires re-encryption or reconnecting all accounts. Keep API credentials, signed links and prompts out of logs.
