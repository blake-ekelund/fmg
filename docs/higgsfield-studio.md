# FMG AI Images and Higgsfield

Open [Marketing → AI Images](https://app.fragrancemarketinggroup.com/marketing/ai-images) and choose **Open Higgsfield**. You can also start in the Image Library by selecting up to ten photos and choosing **Higgsfield**. Owners and admins can connect an FMG account. Owners, admins and marketing staff can also connect their own account. An individual key takes priority even when its daily limit has been reached.

1. Choose **FMG shared → Connect** for a team account, or **My connection → Connect** for individual use. Obtain a key ID and secret from the [Higgsfield API console](https://console.higgsfield.ai). Use a dedicated key for FMG so other apps can keep their own keys. Enter the pair only in FMG's connection form.
2. Set a daily limit. **Verify and connect** requests an upload ticket. The check sends no reference photos and does not test the model or the account balance.
3. Choose 1–10 approved JPEG, PNG or WebP references. Select the main product first. Sage sends resized previews and available product details to FMG’s configured vision model and drafts both fields. Changing the references or crop refreshes untouched fields. Use **New idea** for another suggestion. You can compare a suggestion before replacing manual edits. This uses Sage, without submitting a Higgsfield generation.
4. **Images to create** defaults to one. Choose up to 10 variations of the same scene, then review the count and estimated total before submitting a batch. Each variation is a separate 1K [Muse Image 2.0 Edit](https://docs.higgsfield.ai/docs/models/muse-image-2-0/edit) request at an estimated $0.01 per output. The estimate uses the published price. All variations must fit in the remaining daily allowance. A reservation uses one daily slot per image even if it fails or is discarded. Limits reset at midnight UTC.
5. Keep the studio open until all requests are submitted. FMG uploads the references once, submits up to three requests per step and saves each completed photo to **AI Images** automatically, even when you leave after submission. Reopen the studio and choose **Resume request** after an interruption. Each numbered variation keeps its original request ID. Shared results are visible to FMG owners, admins and marketing staff. Personal results are visible only to the creator until moved. The first reference supplies the default title.
6. Review packaging, labels and colors. Leave results in AI Images until ready to move them.

## Organizing AI images

Open one preview or select images with the checkboxes. Select all applies to the displayed page. Selections carry across pages and clear on a different search or view. Review the selected images and confirm the destination. Keep the window open during transfers. Failed items remain selected for retry.

- **Move to Image Library** adds new files to the Higgsfield folder for general use.
- **Move to product** lets you find one product by SKU, name or scent. New images are secondary lifestyle photos for that SKU. A live storefront may show them immediately, which requires an extra acknowledgment. This action does not push marketplace listings.
- **Delete** moves images to **Trash** for everyone who could see them. Choose **Restore** to bring them back. **Delete forever** requires separate confirmation and removes the private file. It cannot be undone. The job record stays for usage accounting. This does not remove provider history or other library files.

Both destinations allow viewing with a file link. New photos have rep sharing off. Existing identical files in the destination keep their sharing settings. Personal results are visible to the creator until moved. Shared results can be managed by owners, admins and marketing staff.

## Recovery

Reopen Higgsfield to resume an unfinished request. FMG persists the exact submission and reuses its [idempotency key](https://docs.higgsfield.ai/docs/concepts/idempotency) on retry. If a submission cannot be confirmed within 30 minutes, check Higgsfield history before starting again. The scheduled collector checks previously submitted jobs every five minutes for up to 48 hours. It cannot start a generation or move an image. Reopen the studio to retry if the job has not arrived. Discard stops tracking and clears the saved payload. It cannot reverse charges. Replacing or disconnecting a key will interrupt pending requests. Revoke a compromised key at Higgsfield too.

## Deployment

Apply the higgsfield_studio, ai_image_library, higgsfield_batches and higgsfield_review migrations in order. Create a private higgsfield-images bucket for JPEG files up to 6 MB, accessible only to the server. Configure the scheduler with CRON_SECRET. Sage uses the existing server-side ANTHROPIC_API_KEY. Use the existing server storage client and an independent 32-byte random secret encoded as 64 hex characters in the server-only HIGGSFIELD_VAULT_KEY environment variable. Keep the same secret across deployments. The browser cannot read the connection and request tables. Only the authenticated server route accesses them. An encryption key change requires re-encryption or reconnecting all accounts. Keep API credentials, signed links and prompts out of logs.
