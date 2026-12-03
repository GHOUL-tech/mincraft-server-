/**
 * The Lost Soles — Google Sheets Secondary Backup Web App (Google Apps Script)
 *
 * Setup Instructions:
 * 1. Open Google Sheets and create a new spreadsheet (e.g., "The Lost Soles — Backup DB").
 * 2. Go to Extensions -> Apps Script and paste this entire file into Code.gs.
 * 3. (Optional, recommended) Go to Project Settings -> Script Properties and add:
 *      Key: SYNC_SECRET   Value: <same secret as GOOGLE_SHEETS_SYNC_SECRET in .env / Secrets>
 * 4. Click Deploy -> New deployment -> Select type: Web app
 *      - Execute as: Me
 *      - Who has access: Anyone
 * 5. Copy the Web app URL (https://script.google.com/macros/s/.../exec) and set it as
 *    GOOGLE_SHEETS_APP_SCRIPT_URL in both AI Studio Secrets and Vercel Environment Variables.
 */

function doGet(e) {
  return jsonResponse({
    ok: true,
    service: 'the-lost-soles-sheets-backup',
    timestamp: new Date().toISOString(),
  });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(15000)) {
      return jsonResponse({ ok: false, error: 'Spreadsheet lock timeout. Try again shortly.' });
    }

    var rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var payload = JSON.parse(rawBody);

    var expectedSecret = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET') || '';
    if (expectedSecret && String(payload.secret || '') !== expectedSecret) {
      return jsonResponse({ ok: false, error: 'Unauthorized sync secret.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var snapshot = payload.snapshot || {};
    var eventName = String(payload.event || 'SYNC');
    var stateVersion = Number(payload.stateVersion || Date.now());

    // 1. Server Config
    var pub = snapshot.serverConfigPublic || {};
    var priv = snapshot.serverConfigPrivate || {};
    writeTableSheet(
      ss,
      'Server_Config',
      ['Key', 'Value', 'Updated At', 'Updated By'],
      [
        ['serverOnline', String(Boolean(pub.serverOnline)), formatTs(pub.updatedAt), String(pub.updatedBy || '')],
        ['onlinePlayers', String(pub.onlinePlayers || 0), formatTs(pub.updatedAt), String(pub.updatedBy || '')],
        ['maxPlayers', String(pub.maxPlayers || 100), formatTs(pub.updatedAt), String(pub.updatedBy || '')],
        ['recruitmentOpen', String(Boolean(pub.recruitmentOpen)), formatTs(pub.updatedAt), String(pub.updatedBy || '')],
        ['motd', String(pub.motd || ''), formatTs(pub.updatedAt), String(pub.updatedBy || '')],
        ['serverIp', String(priv.serverIp || ''), formatTs(priv.updatedAt), 'System'],
        ['serverPort', String(priv.serverPort || '25565'), formatTs(priv.updatedAt), 'System'],
        ['serverVersion', String(priv.serverVersion || ''), formatTs(priv.updatedAt), 'System'],
      ]
    );

    // 2. Pending Users
    var pendingUsers = snapshot.pendingUsers || [];
    writeTableSheet(
      ss,
      'Pending_Users',
      ['ID', 'OC Name', 'IGN', 'Email', 'Age', 'Gender', 'Country', 'Status', 'Reviewed By', 'Created At', 'Updated At'],
      pendingUsers.map(function (p) {
        return [
          str(p.id),
          str(p.ocName),
          str(p.ign),
          str(p.email),
          num(p.age),
          str(p.gender),
          str(p.country),
          str(p.status),
          str(p.reviewedBy),
          formatTs(p.createdAt),
          formatTs(p.updatedAt),
        ];
      })
    );

    // 3. Approved / Banned Players
    var users = snapshot.users || [];
    writeTableSheet(
      ss,
      'Users',
      ['ID', 'OC Name', 'IGN', 'Email', 'Age', 'Gender', 'Country', 'Server Code', 'Server IP', 'Status', 'Ban Reason', 'Banned By', 'Approved By', 'Created At', 'Updated At'],
      users.map(function (u) {
        return [
          str(u.id),
          str(u.ocName),
          str(u.ign),
          str(u.email),
          num(u.age),
          str(u.gender),
          str(u.country),
          str(u.serverCode),
          str(u.serverIp),
          str(u.status),
          str(u.banReason),
          str(u.bannedBy),
          str(u.approvedBy),
          formatTs(u.createdAt),
          formatTs(u.updatedAt),
        ];
      })
    );

    // 4. Admins
    var admins = snapshot.admins || [];
    writeTableSheet(
      ss,
      'Admins',
      ['Admin ID', 'Username', 'Email', 'Role', 'Slot Index', 'Active', 'Created By', 'Created At', 'Updated At'],
      admins.map(function (a) {
        return [
          str(a.adminId),
          str(a.username),
          str(a.email),
          str(a.role),
          num(a.slotIndex),
          String(Boolean(a.active)),
          str(a.createdBy),
          formatTs(a.createdAt),
          formatTs(a.updatedAt),
        ];
      })
    );

    // 5. News
    var news = snapshot.news || [];
    writeTableSheet(
      ss,
      'News',
      ['ID', 'Title', 'Category', 'Summary', 'Content', 'Image URL', 'Author Name', 'Author Role', 'Flagged For Deletion', 'Flagged By', 'Flag Reason', 'Created At', 'Updated At'],
      news.map(function (n) {
        return [
          str(n.id),
          str(n.title),
          str(n.category),
          str(n.summary),
          str(n.content),
          str(n.imageUrl),
          str(n.authorName),
          str(n.authorRole),
          String(Boolean(n.flaggedForDeletion)),
          str(n.flaggedBy),
          str(n.flagReason),
          formatTs(n.createdAt),
          formatTs(n.updatedAt),
        ];
      })
    );

    // 6. Community Posts
    var posts = snapshot.communityPosts || [];
    writeTableSheet(
      ss,
      'Community_Posts',
      ['ID', 'Author UID', 'Author Name', 'Author IGN', 'Badge', 'Title', 'Caption', 'Image URL', 'Likes', 'Comments', 'Created At', 'Updated At'],
      posts.map(function (p) {
        return [
          str(p.id),
          str(p.authorUid),
          str(p.authorName),
          str(p.authorIgn),
          str(p.authorBadge),
          str(p.title),
          str(p.caption),
          str(p.imageUrl),
          num(p.likesCount),
          num(p.commentsCount),
          formatTs(p.createdAt),
          formatTs(p.updatedAt),
        ];
      })
    );

    // 7. Post Comments
    var postCommentsMap = snapshot.postComments || {};
    var commentRows = [];
    Object.keys(postCommentsMap).forEach(function (postId) {
      var list = postCommentsMap[postId] || [];
      list.forEach(function (c) {
        commentRows.push([
          str(postId),
          str(c.id),
          str(c.authorUid),
          str(c.authorName),
          str(c.authorBadge),
          str(c.text),
          formatTs(c.createdAt),
        ]);
      });
    });
    writeTableSheet(
      ss,
      'Post_Comments',
      ['Post ID', 'Comment ID', 'Author UID', 'Author Name', 'Badge', 'Text', 'Created At'],
      commentRows
    );

    // 8. Reports
    var reports = snapshot.reports || [];
    writeTableSheet(
      ss,
      'Reports',
      ['ID', 'Post ID', 'Post Title', 'Post Author', 'Reporter UID', 'Reporter Name', 'Reason', 'Status', 'Resolved By', 'Created At', 'Updated At'],
      reports.map(function (r) {
        return [
          str(r.id),
          str(r.postId),
          str(r.postTitle),
          str(r.postAuthorName),
          str(r.reporterUid),
          str(r.reporterName),
          str(r.reason),
          str(r.status),
          str(r.resolvedBy),
          formatTs(r.createdAt),
          formatTs(r.updatedAt),
        ];
      })
    );

    // 9. Admin Applications
    var adminApps = snapshot.adminApplications || [];
    writeTableSheet(
      ss,
      'Admin_Applications',
      ['ID', 'Applicant UID', 'Real Name', 'IGN', 'Email', 'Age', 'Country', 'Languages', 'Fluent English', 'Device', 'Desired Admin ID', 'Why Admin', 'Education', 'Experience', 'Hours/Week', 'Scenario Response', 'Status', 'Assigned Role', 'Reviewed By', 'Created At', 'Updated At'],
      adminApps.map(function (a) {
        return [
          str(a.id),
          str(a.applicantUid),
          str(a.realFullName),
          str(a.ign),
          str(a.professionalEmail),
          num(a.age),
          str(a.country),
          str(a.languagesSpoken),
          String(Boolean(a.fluentEnglish)),
          str(a.primaryDevice),
          str(a.desiredAdminUsername),
          str(a.whyAdmin),
          str(a.education),
          str(a.moderationExperience),
          str(a.hoursPerWeek),
          str(a.scenarioResponse),
          str(a.status),
          str(a.assignedRole),
          str(a.reviewedBy),
          formatTs(a.createdAt),
          formatTs(a.updatedAt),
        ];
      })
    );

    // 10. Ban Requests
    var banRequests = snapshot.banRequests || [];
    writeTableSheet(
      ss,
      'Ban_Requests',
      ['ID', 'Target User ID', 'Target IGN', 'Target OC', 'Reason', 'Requested By', 'Role', 'Status', 'Reviewed By', 'Created At', 'Updated At'],
      banRequests.map(function (b) {
        return [
          str(b.id),
          str(b.targetUserId),
          str(b.targetIgn),
          str(b.targetOcName),
          str(b.reason),
          str(b.requestedByName),
          str(b.requestedByRole),
          str(b.status),
          str(b.reviewedBy),
          formatTs(b.createdAt),
          formatTs(b.updatedAt),
        ];
      })
    );

    // 11. Promotion Requests
    var promoRequests = snapshot.promotionRequests || [];
    writeTableSheet(
      ss,
      'Promotion_Requests',
      ['ID', 'Staff Admin ID', 'Staff Username', 'Current Role', 'Requested Role', 'Justification', 'Status', 'Reviewed By', 'Created At', 'Updated At'],
      promoRequests.map(function (p) {
        return [
          str(p.id),
          str(p.staffAdminId),
          str(p.staffUsername),
          str(p.currentRole),
          str(p.requestedRole),
          str(p.justification),
          str(p.status),
          str(p.reviewedBy),
          formatTs(p.createdAt),
          formatTs(p.updatedAt),
        ];
      })
    );

    // 12. Support Messages
    var supportMsgsMap = snapshot.supportMessages || {};
    var supportRows = [];
    Object.keys(supportMsgsMap).forEach(function (threadId) {
      var list = supportMsgsMap[threadId] || [];
      list.forEach(function (m) {
        supportRows.push([
          str(threadId),
          str(m.id),
          str(m.senderType),
          str(m.senderName),
          str(m.senderUid),
          str(m.text),
          formatTs(m.createdAt),
        ]);
      });
    });
    writeTableSheet(
      ss,
      'Support_Messages',
      ['Thread ID', 'Message ID', 'Sender Type', 'Sender Name', 'Sender UID', 'Text', 'Created At'],
      supportRows
    );

    // 13. Audit Logs
    var auditLogs = snapshot.auditLogs || [];
    writeTableSheet(
      ss,
      'Audit_Logs',
      ['ID', 'Actor Name', 'Actor Role', 'Action', 'Target', 'Details', 'Created At'],
      auditLogs.map(function (l) {
        return [
          str(l.id),
          str(l.actorName),
          str(l.actorRole),
          str(l.action),
          str(l.target),
          str(l.details),
          formatTs(l.createdAt),
        ];
      })
    );

    // 14. Append to Sync_History
    appendSyncHistory(ss, eventName, stateVersion, users.length, news.length, posts.length);

    return jsonResponse({
      ok: true,
      event: eventName,
      stateVersion: stateVersion,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (ignore) {}
  }
}

function writeTableSheet(ss, sheetName, headers, rows) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  sheet.clearContents();
  var allRows = [headers].concat(rows);
  if (allRows.length > 0 && headers.length > 0) {
    sheet.getRange(1, 1, allRows.length, headers.length).setValues(allRows);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
}

function appendSyncHistory(ss, eventName, stateVersion, usersCount, newsCount, postsCount) {
  var name = 'Sync_History';
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, 6).setValues([
      ['Synced At', 'Event', 'State Version', 'Users', 'News', 'Community Posts'],
    ]);
    sheet.getRange(1, 1, 1, 6).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  sheet.appendRow([
    new Date().toISOString(),
    eventName,
    stateVersion,
    usersCount,
    newsCount,
    postsCount,
  ]);
  var lastRow = sheet.getLastRow();
  if (lastRow > 501) {
    sheet.deleteRows(2, lastRow - 501);
  }
}

function str(v) {
  return v === undefined || v === null ? '' : String(v);
}

function num(v) {
  var n = Number(v);
  return isNaN(n) ? 0 : n;
}

function formatTs(v) {
  if (!v) return '';
  var n = Number(v);
  if (!isNaN(n) && n > 0) {
    return new Date(n).toISOString();
  }
  return String(v);
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
