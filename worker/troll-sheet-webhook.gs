/**
 * Google Apps Script Webhook for UrbanMasque_Stream_Troll_Log
 *
 * Setup (takes 60 seconds):
 *   1. Open UrbanMasque_Stream_Troll_Log in Google Sheets -> Extensions -> Apps Script.
 *   2. Paste this file, set WEBHOOK_SECRET to a strong random string.
 *   3. Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).
 *   4. Save the Web App URL and secret into Cloudflare Worker secrets:
 *        npx wrangler secret put TROLL_WEBHOOK_URL
 *        npx wrangler secret put TROLL_WEBHOOK_SECRET
 */
const WEBHOOK_SECRET = 'REPLACE_WITH_YOUR_RANDOM_SECRET';
const TAB_NAME = 'Troll_Log';

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents || '{}');
    if (WEBHOOK_SECRET && payload.secret !== WEBHOOK_SECRET) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(TAB_NAME) || ss.getSheets()[0];
    sheet.appendRow([
      payload.timestamp || new Date().toISOString(),
      payload.username || 'Unknown',
      payload.message || '',
      payload.reason || 'Flagged troll/bait',
      payload.actionTaken || 'Logged',
      payload.blockedOnYouTube || 'Pending',
    ]);

    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
