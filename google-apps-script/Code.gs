/**
 * The Lost Soles — Google Sheets Data Server & Backup Web App (Google Apps Script)
 * Target Spreadsheet ID: 1VoD7oh3qo0a2X-qjfyxOqzXge2GnXSniP30bTcbKFEQ
 *
 * Setup / Update Instructions:
 * 1. Open https://docs.google.com/spreadsheets/d/1VoD7oh3qo0a2X-qjfyxOqzXge2GnXSniP30bTcbKFEQ/edit
 *    -> Extensions -> Apps Script, replace Code.gs with this file, and click Save.
 * 2. Select "testSetup" in the toolbar and click Run once to ensure permissions are granted.
 * 3. Click Deploy -> Manage deployments -> Edit (pencil) -> Version: New version -> Deploy
 *    (or New deployment -> Web app -> Execute as: Me, Who has access: Anyone).
 * 4. Keep GOOGLE_SHEETS_APP_SCRIPT_URL set to the /exec URL in AI Studio Secrets & Vercel.
 */

var TARGET_SPREADSHEET_ID = '1VoD7oh3qo0a2X-qjfyxOqzXge2GnXSniP30bTcbKFEQ';
var MAX_CELL_CHARS = 45000;
var SYSTEM_SNAPSHOT_SHEET = '_System_Snapshot';

function getTargetSpreadsheet_() {
  if (TARGET_SPREADSHEET_ID) {
    try {
      return SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
    } catch (err) {
      var active = SpreadsheetApp.getActiveSpreadsheet();
      if (active) return active;
      throw new Error('Cannot open spreadsheet ' + TARGET_SPREADSHEET_ID + ': ' + err.message);
    }
  }
  var fallback = SpreadsheetApp.getActiveSpreadsheet();
  if (!fallback) {
    throw new Error('No active spreadsheet found. Set TARGET_SPREADSHEET_ID.');
  }
  return fallback;
}

function testSetup() {
  var ss = getTargetSpreadsheet_();
  var existingHasData = spreadsheetHasSavedRecords_(ss);
  if (!existingHasData) {
    syncSnapshotToSpreadsheet_(
      ss,
      {
        serverConfigPublic: {
          serverOnline: true,
          onlinePlayers: 24,
          maxPlayers: 100,
          recruitmentOpen: false,
          motd: 'Season IV: Echoes of the Deepslate · Whitelisted Survival',
          updatedBy: 'AppsScript',
          updatedAt: Date.now(),
        },
        serverConfigPrivate: {
          serverIp: 'play.thelostsoles.net',
          serverPort: '25565',
          serverVersion: 'Java & Bedrock 1.21.4',
          updatedAt: Date.now(),
        },
        pendingUsers: [],
        users: [],
        admins: [],
        news: [],
        communityPosts: [],
        postComments: {},
        reports: [],
        adminApplications: [],
        banRequests: [],
        promotionRequests: [],
        supportMessages: {},
        auditLogs: [],
      },
      'MANUAL_TEST_SETUP',
      Date.now(),
      null
    );
  }
  Logger.log('Setup verified on spreadsheet: ' + ss.getName() + ' (' + ss.getId() + ')');
}

function doGet(e) {
  try {
    var ss = getTargetSpreadsheet_();
    var counts = getSpreadsheetCounts_(ss);
    var stateVersion = getSheetSnapshotVersion_(ss);
    return jsonResponse({
      ok: true,
      service: 'the-lost-soles-sheets-backup',
      supportsPull: true,
      stateVersion: stateVersion,
      spreadsheetId: ss.getId(),
      spreadsheetName: ss.getName(),
      sheetsCount: ss.getSheets().length,
      counts: counts,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      service: 'the-lost-soles-sheets-backup',
      error: err && err.message ? err.message : String(err),
      timestamp: new Date().toISOString(),
    });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(25000)) {
      return jsonResponse({ ok: false, error: 'Spreadsheet lock timeout. Try again shortly.' });
    }

    var rawBody = '';
    if (e && e.postData && e.postData.contents) {
      rawBody = e.postData.contents;
    } else if (e && e.parameter && e.parameter.payload) {
      rawBody = e.parameter.payload;
    } else {
      rawBody = '{}';
    }

    var payload;
    try {
      payload = JSON.parse(rawBody);
    } catch (parseErr) {
      return jsonResponse({ ok: false, error: 'Invalid JSON body: ' + parseErr.message });
    }

    var expectedSecret = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET') || '';
    if (expectedSecret && String(payload.secret || '') !== expectedSecret) {
      return jsonResponse({ ok: false, error: 'Unauthorized sync secret.' });
    }

    var ss = getTargetSpreadsheet_();
    var action = String(payload.action || 'push').toLowerCase();

    if (action === 'pull') {
      var pulled = readSnapshotFromSpreadsheet_(ss);
      return jsonResponse({
        ok: true,
        action: 'pull',
        spreadsheetId: ss.getId(),
        spreadsheetName: ss.getName(),
        stateVersion: Number(pulled.stateVersion || 0),
        snapshot: pulled.snapshot,
        counts: getSnapshotCounts_(pulled.snapshot),
        pulledAt: new Date().toISOString(),
      });
    }

    var snapshot = payload.snapshot || {};
    var fullStateJson = typeof payload.fullStateJson === 'string' ? payload.fullStateJson : '';
    var eventName = String(payload.event || 'SYNC');
    var stateVersion = Number(payload.stateVersion || Date.now());
    var forceOverwrite = Boolean(payload.forceOverwrite);

    // Safety guard: never wipe non-empty Sheets data with an accidental blank cold-start push
    if (!forceOverwrite && isSnapshotEmpty_(snapshot) && spreadsheetHasSavedRecords_(ss)) {
      var existing = readSnapshotFromSpreadsheet_(ss);
      return jsonResponse({
        ok: true,
        skippedOverwrite: true,
        reason: 'Protected existing Sheets data from empty cold-start overwrite.',
        spreadsheetId: ss.getId(),
        stateVersion: Number(existing.stateVersion || stateVersion),
        counts: getSnapshotCounts_(existing.snapshot),
        syncedAt: new Date().toISOString(),
      });
    }

    syncSnapshotToSpreadsheet_(ss, snapshot, eventName, stateVersion, fullStateJson);

    return jsonResponse({
      ok: true,
      action: 'push',
      event: eventName,
      spreadsheetId: ss.getId(),
      stateVersion: stateVersion,
      counts: getSnapshotCounts_(snapshot),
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

function isSnapshotEmpty_(snapshot) {
  if (!snapshot) return true;
  var usersLen = (snapshot.users || []).length;
  var pendingLen = (snapshot.pendingUsers || []).length;
  var postsLen = (snapshot.communityPosts || []).length;
  var appsLen = (snapshot.adminApplications || []).length;
  var adminsLen = (snapshot.admins || []).length;
  var threadsLen = (snapshot.supportThreads || []).length;
  var logsLen = (snapshot.auditLogs || []).length;
  return (
    usersLen === 0 &&
    pendingLen === 0 &&
    postsLen === 0 &&
    appsLen === 0 &&
    adminsLen <= 1 &&
    threadsLen === 0 &&
    logsLen === 0
  );
}

function getSnapshotCounts_(snapshot) {
  return {
    users: (snapshot.users || []).length,
    pendingUsers: (snapshot.pendingUsers || []).length,
    admins: (snapshot.admins || []).length,
    news: (snapshot.news || []).length,
    communityPosts: (snapshot.communityPosts || []).length,
    auditLogs: (snapshot.auditLogs || []).length,
  };
}

function getSpreadsheetCounts_(ss) {
  return {
    users: Math.max(0, getSheetRowCount_(ss, 'Users') - 1),
    pendingUsers: Math.max(0, getSheetRowCount_(ss, 'Pending_Users') - 1),
    admins: Math.max(0, getSheetRowCount_(ss, 'Admins') - 1),
    news: Math.max(0, getSheetRowCount_(ss, 'News') - 1),
    communityPosts: Math.max(0, getSheetRowCount_(ss, 'Community_Posts') - 1),
  };
}

function getSheetRowCount_(ss, name) {
  var sheet = ss.getSheetByName(name);
  return sheet ? sheet.getLastRow() : 0;
}

function getSheetSnapshotVersion_(ss) {
  var snapSheet = ss.getSheetByName(SYSTEM_SNAPSHOT_SHEET);
  if (snapSheet && snapSheet.getLastRow() >= 2) {
    var val = Number(snapSheet.getRange(2, 1).getValue() || 0);
    if (!isNaN(val) && val > 0) return val;
  }
  return 0;
}

function spreadsheetHasSavedRecords_(ss) {
  var snapSheet = ss.getSheetByName(SYSTEM_SNAPSHOT_SHEET);
  if (snapSheet && snapSheet.getLastRow() >= 2) {
    return true;
  }
  return (
    getSheetRowCount_(ss, 'Users') > 1 ||
    getSheetRowCount_(ss, 'Pending_Users') > 1 ||
    getSheetRowCount_(ss, 'Community_Posts') > 1 ||
    getSheetRowCount_(ss, 'Admins') > 2 ||
    getSheetRowCount_(ss, 'Admin_Applications') > 1 ||
    getSheetRowCount_(ss, 'Audit_Logs') > 1
  );
}

function writeSystemSnapshotSheet_(ss, stateVersion, fullStateJson) {
  if (!fullStateJson) return;
  var sheet = ss.getSheetByName(SYSTEM_SNAPSHOT_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(SYSTEM_SNAPSHOT_SHEET);
  }
  var chunks = [];
  for (var i = 0; i < fullStateJson.length; i += MAX_CELL_CHARS) {
    chunks.push([String(stateVersion || Date.now()), chunks.length, fullStateJson.slice(i, i + MAX_CELL_CHARS)]);
  }
  if (chunks.length === 0) return;

  var rows = [['stateVersion', 'chunkIndex', 'chunkData']].concat(chunks);
  var prevLastRow = sheet.getLastRow();
  sheet.getRange(1, 1, rows.length, 3).setValues(rows);
  if (prevLastRow > rows.length) {
    sheet.getRange(rows.length + 1, 1, prevLastRow - rows.length, 3).clearContent();
  }
}

function readSnapshotFromSpreadsheet_(ss) {
  // 1. Try lossless chunked JSON snapshot first (preserves password hashes, likes, full metadata)
  var snapSheet = ss.getSheetByName(SYSTEM_SNAPSHOT_SHEET);
  if (snapSheet && snapSheet.getLastRow() >= 2) {
    var vals = snapSheet.getRange(2, 1, snapSheet.getLastRow() - 1, 3).getValues();
    var version = 0;
    var parts = [];
    for (var i = 0; i < vals.length; i++) {
      if (vals[i][2] !== '' && vals[i][2] !== null && vals[i][2] !== undefined) {
        if (!version && vals[i][0]) version = Number(vals[i][0]) || 0;
        parts.push(String(vals[i][2]));
      }
    }
    var joined = parts.join('');
    if (joined.length > 2) {
      try {
        var parsed = JSON.parse(joined);
        return {
          stateVersion: Number(parsed.stateVersion || version || Date.now()),
          snapshot: parsed,
        };
      } catch (ignore) {}
    }
  }

  // 2. Fallback: reconstruct directly from the 13 human-readable spreadsheet tabs
  var configRows = readTableObjects_(ss, 'Server_Config');
  var cfgMap = {};
  configRows.forEach(function (r) {
    cfgMap[String(r['Key'] || '')] = r['Value'];
  });

  var pubUpdatedAt = Date.now();
  var serverConfigPublic = {
    serverOnline: String(cfgMap['serverOnline']) !== 'false',
    onlinePlayers: Number(cfgMap['onlinePlayers'] || 0),
    maxPlayers: Number(cfgMap['maxPlayers'] || 100),
    recruitmentOpen: String(cfgMap['recruitmentOpen']) === 'true',
    motd: String(cfgMap['motd'] || 'Season IV: Echoes of the Deepslate · Whitelisted Survival'),
    updatedBy: 'SheetsSync',
    updatedAt: pubUpdatedAt,
  };
  var serverConfigPrivate = {
    serverIp: String(cfgMap['serverIp'] || 'play.thelostsoles.net'),
    serverPort: String(cfgMap['serverPort'] || '25565'),
    serverVersion: String(cfgMap['serverVersion'] || 'Java & Bedrock 1.21.4'),
    updatedAt: pubUpdatedAt,
  };

  var pendingUsers = readTableObjects_(ss, 'Pending_Users').map(function (r) {
    var email = String(r['Email'] || '');
    return {
      id: String(r['ID'] || ''),
      ocName: String(r['OC Name'] || ''),
      ign: String(r['IGN'] || ''),
      email: email,
      emailLower: email.toLowerCase(),
      age: Number(r['Age'] || 18),
      gender: String(r['Gender'] || 'Prefer not to say'),
      country: String(r['Country'] || ''),
      passwordHash: '',
      status: String(r['Status'] || 'pending'),
      reviewedBy: String(r['Reviewed By'] || ''),
      createdAt: parseTs(r['Created At']),
      updatedAt: parseTs(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var users = readTableObjects_(ss, 'Users').map(function (r) {
    var email = String(r['Email'] || '');
    return {
      id: String(r['ID'] || ''),
      authUid: '',
      ocName: String(r['OC Name'] || ''),
      ign: String(r['IGN'] || ''),
      email: email,
      emailLower: email.toLowerCase(),
      age: Number(r['Age'] || 18),
      gender: String(r['Gender'] || 'Prefer not to say'),
      country: String(r['Country'] || ''),
      passwordHash: '',
      serverCode: String(r['Server Code'] || ''),
      serverIp: String(r['Server IP'] || serverConfigPrivate.serverIp),
      status: String(r['Status'] || 'active'),
      banReason: String(r['Ban Reason'] || ''),
      bannedBy: String(r['Banned By'] || ''),
      approvedBy: String(r['Approved By'] || 'Admin'),
      createdAt: parseTs(r['Created At']),
      updatedAt: parseTs(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var admins = readTableObjects_(ss, 'Admins').map(function (r) {
    var adminId = String(r['Admin ID'] || '').toLowerCase();
    var email = String(r['Email'] || '');
    return {
      id: adminId,
      adminId: adminId,
      username: String(r['Username'] || adminId),
      email: email,
      emailLower: email.toLowerCase(),
      authUid: '',
      role: String(r['Role'] || 'Reception Admin'),
      slotIndex: Number(r['Slot Index'] || 0),
      passwordHash: '',
      active: String(r['Active']) !== 'false',
      createdBy: String(r['Created By'] || 'System'),
      createdAt: parseTs(r['Created At']),
      updatedAt: parseTs(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.adminId); });

  var news = readTableObjects_(ss, 'News').map(function (r) {
    return {
      id: String(r['ID'] || ''),
      title: String(r['Title'] || ''),
      category: String(r['Category'] || 'Announcement'),
      summary: String(r['Summary'] || ''),
      content: String(r['Content'] || ''),
      imageUrl: String(r['Image URL'] || ''),
      authorName: String(r['Author Name'] || 'Admin Team'),
      authorRole: String(r['Author Role'] || 'Super Admin'),
      authorUid: 'admin_rahin',
      flaggedForDeletion: String(r['Flagged For Deletion']) === 'true',
      flaggedBy: String(r['Flagged By'] || ''),
      flagReason: String(r['Flag Reason'] || ''),
      createdAt: parseTs(r['Created At']),
      updatedAt: parseTs(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var communityPosts = readTableObjects_(ss, 'Community_Posts').map(function (r) {
    return {
      id: String(r['ID'] || ''),
      authorUid: String(r['Author UID'] || ''),
      authorName: String(r['Author Name'] || ''),
      authorIgn: String(r['Author IGN'] || ''),
      authorBadge: String(r['Badge'] || 'Member'),
      title: String(r['Title'] || ''),
      caption: String(r['Caption'] || ''),
      imageUrl: String(r['Image URL'] || ''),
      storagePath: '',
      likesCount: Number(r['Likes'] || 0),
      commentsCount: Number(r['Comments'] || 0),
      likesBy: [],
      createdAt: parseTs(r['Created At']),
      updatedAt: parseTs(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var postComments = {};
  readTableObjects_(ss, 'Post_Comments').forEach(function (r) {
    var postId = String(r['Post ID'] || '');
    var commentId = String(r['Comment ID'] || '');
    if (!postId || !commentId) return;
    if (!postComments[postId]) postComments[postId] = [];
    postComments[postId].push({
      id: commentId,
      authorUid: String(r['Author UID'] || ''),
      authorName: String(r['Author Name'] || ''),
      authorBadge: String(r['Badge'] || 'Member'),
      text: String(r['Text'] || ''),
      createdAt: parseTs(r['Created At']),
    });
  });

  var reports = readTableObjects_(ss, 'Reports').map(function (r) {
    return {
      id: String(r['ID'] || ''),
      postId: String(r['Post ID'] || ''),
      postTitle: String(r['Post Title'] || ''),
      postAuthorName: String(r['Post Author'] || ''),
      postImageUrl: '',
      postStoragePath: '',
      reporterUid: String(r['Reporter UID'] || ''),
      reporterName: String(r['Reporter Name'] || ''),
      reason: String(r['Reason'] || ''),
      status: String(r['Status'] || 'open'),
      resolvedBy: String(r['Resolved By'] || ''),
      createdAt: parseTs(r['Created At']),
      updatedAt: parseTs(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var adminApplications = readTableObjects_(ss, 'Admin_Applications').map(function (r) {
    return {
      id: String(r['ID'] || ''),
      applicantUid: String(r['Applicant UID'] || ''),
      realFullName: String(r['Real Name'] || ''),
      ign: String(r['IGN'] || ''),
      professionalEmail: String(r['Email'] || ''),
      age: Number(r['Age'] || 18),
      country: String(r['Country'] || ''),
      languagesSpoken: String(r['Languages'] || ''),
      fluentEnglish: String(r['Fluent English']) !== 'false',
      primaryDevice: String(r['Device'] || 'PC'),
      desiredAdminUsername: String(r['Desired Admin ID'] || ''),
      desiredPasswordHash: '',
      whyAdmin: String(r['Why Admin'] || ''),
      education: String(r['Education'] || ''),
      moderationExperience: String(r['Experience'] || ''),
      hoursPerWeek: String(r['Hours/Week'] || ''),
      scenarioResponse: String(r['Scenario Response'] || ''),
      status: String(r['Status'] || 'pending'),
      assignedRole: String(r['Assigned Role'] || ''),
      reviewedBy: String(r['Reviewed By'] || ''),
      createdAt: parseTs(r['Created At']),
      updatedAt: parseTs(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var banRequests = readTableObjects_(ss, 'Ban_Requests').map(function (r) {
    return {
      id: String(r['ID'] || ''),
      targetUserId: String(r['Target User ID'] || ''),
      targetIgn: String(r['Target IGN'] || ''),
      targetOcName: String(r['Target OC'] || ''),
      reason: String(r['Reason'] || ''),
      requestedByUid: '',
      requestedByName: String(r['Requested By'] || ''),
      requestedByRole: String(r['Role'] || ''),
      status: String(r['Status'] || 'pending'),
      reviewedBy: String(r['Reviewed By'] || ''),
      createdAt: parseTs(r['Created At']),
      updatedAt: parseTs(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var promotionRequests = readTableObjects_(ss, 'Promotion_Requests').map(function (r) {
    return {
      id: String(r['ID'] || ''),
      staffUid: '',
      staffAdminId: String(r['Staff Admin ID'] || ''),
      staffUsername: String(r['Staff Username'] || ''),
      currentRole: String(r['Current Role'] || ''),
      requestedRole: String(r['Requested Role'] || ''),
      justification: String(r['Justification'] || ''),
      status: String(r['Status'] || 'pending'),
      reviewedBy: String(r['Reviewed By'] || ''),
      createdAt: parseTs(r['Created At']),
      updatedAt: parseTs(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var supportMessages = {};
  var threadMap = {};
  readTableObjects_(ss, 'Support_Messages').forEach(function (r) {
    var threadId = String(r['Thread ID'] || '');
    var msgId = String(r['Message ID'] || '');
    if (!threadId || !msgId) return;
    if (!supportMessages[threadId]) supportMessages[threadId] = [];
    var createdAt = parseTs(r['Created At']);
    supportMessages[threadId].push({
      id: msgId,
      senderUid: String(r['Sender UID'] || ''),
      senderName: String(r['Sender Name'] || ''),
      senderType: String(r['Sender Type'] || 'player'),
      text: String(r['Text'] || ''),
      createdAt: createdAt,
    });
    threadMap[threadId] = {
      id: threadId,
      playerUid: threadId,
      playerName: String(r['Sender Name'] || 'Player'),
      playerIgn: '',
      lastMessage: String(r['Text'] || ''),
      unreadByAdmin: String(r['Sender Type']) === 'player',
      createdAt: createdAt,
      updatedAt: createdAt,
    };
  });
  var supportThreads = Object.keys(threadMap).map(function (k) { return threadMap[k]; });

  var auditLogs = readTableObjects_(ss, 'Audit_Logs').map(function (r) {
    return {
      id: String(r['ID'] || ''),
      actorUid: '',
      actorName: String(r['Actor Name'] || ''),
      actorRole: String(r['Actor Role'] || ''),
      action: String(r['Action'] || ''),
      target: String(r['Target'] || ''),
      details: String(r['Details'] || ''),
      createdAt: parseTs(r['Created At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var hasData =
    users.length > 0 ||
    pendingUsers.length > 0 ||
    communityPosts.length > 0 ||
    admins.length > 1 ||
    auditLogs.length > 0;

  return {
    stateVersion: hasData ? Date.now() : 0,
    snapshot: {
      stateVersion: hasData ? Date.now() : 0,
      serverConfigPublic: serverConfigPublic,
      serverConfigPrivate: serverConfigPrivate,
      pendingUsers: pendingUsers,
      users: users,
      admins: admins,
      news: news,
      communityPosts: communityPosts,
      postComments: postComments,
      reports: reports,
      adminApplications: adminApplications,
      banRequests: banRequests,
      promotionRequests: promotionRequests,
      supportThreads: supportThreads,
      supportMessages: supportMessages,
      auditLogs: auditLogs,
    },
  };
}

function readTableObjects_(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  var data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = data[0];
  var rows = [];
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var nonEmpty = false;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var val = row[c];
      if (val !== '' && val !== null && val !== undefined) nonEmpty = true;
      obj[String(headers[c])] = val;
    }
    if (nonEmpty) rows.push(obj);
  }
  return rows;
}

function syncSnapshotToSpreadsheet_(ss, snapshot, eventName, stateVersion, fullStateJson) {
  var pub = snapshot.serverConfigPublic || {};
  var priv = snapshot.serverConfigPrivate || {};
  writeTableSheet(
    ss,
    'Server_Config',
    ['Key', 'Value', 'Updated At', 'Updated By'],
    [
      ['serverOnline', String(Boolean(pub.serverOnline)), formatTs(pub.updatedAt), str(pub.updatedBy)],
      ['onlinePlayers', num(pub.onlinePlayers), formatTs(pub.updatedAt), str(pub.updatedBy)],
      ['maxPlayers', num(pub.maxPlayers || 100), formatTs(pub.updatedAt), str(pub.updatedBy)],
      ['recruitmentOpen', String(Boolean(pub.recruitmentOpen)), formatTs(pub.updatedAt), str(pub.updatedBy)],
      ['motd', str(pub.motd), formatTs(pub.updatedAt), str(pub.updatedBy)],
      ['serverIp', str(priv.serverIp), formatTs(priv.updatedAt), 'System'],
      ['serverPort', str(priv.serverPort || '25565'), formatTs(priv.updatedAt), 'System'],
      ['serverVersion', str(priv.serverVersion), formatTs(priv.updatedAt), 'System'],
    ]
  );

  var pendingUsers = snapshot.pendingUsers || [];
  writeTableSheet(
    ss,
    'Pending_Users',
    ['ID', 'OC Name', 'IGN', 'Email', 'Age', 'Gender', 'Country', 'Status', 'Reviewed By', 'Created At', 'Updated At'],
    pendingUsers.map(function (p) {
      return [str(p.id), str(p.ocName), str(p.ign), str(p.email), num(p.age), str(p.gender), str(p.country), str(p.status), str(p.reviewedBy), formatTs(p.createdAt), formatTs(p.updatedAt)];
    })
  );

  var users = snapshot.users || [];
  writeTableSheet(
    ss,
    'Users',
    ['ID', 'OC Name', 'IGN', 'Email', 'Age', 'Gender', 'Country', 'Server Code', 'Server IP', 'Status', 'Ban Reason', 'Banned By', 'Approved By', 'Created At', 'Updated At'],
    users.map(function (u) {
      return [str(u.id), str(u.ocName), str(u.ign), str(u.email), num(u.age), str(u.gender), str(u.country), str(u.serverCode), str(u.serverIp), str(u.status), str(u.banReason), str(u.bannedBy), str(u.approvedBy), formatTs(u.createdAt), formatTs(u.updatedAt)];
    })
  );

  var admins = snapshot.admins || [];
  writeTableSheet(
    ss,
    'Admins',
    ['Admin ID', 'Username', 'Email', 'Role', 'Slot Index', 'Active', 'Created By', 'Created At', 'Updated At'],
    admins.map(function (a) {
      return [str(a.adminId), str(a.username), str(a.email), str(a.role), num(a.slotIndex), String(Boolean(a.active)), str(a.createdBy), formatTs(a.createdAt), formatTs(a.updatedAt)];
    })
  );

  var news = snapshot.news || [];
  writeTableSheet(
    ss,
    'News',
    ['ID', 'Title', 'Category', 'Summary', 'Content', 'Image URL', 'Author Name', 'Author Role', 'Flagged For Deletion', 'Flagged By', 'Flag Reason', 'Created At', 'Updated At'],
    news.map(function (n) {
      return [str(n.id), str(n.title), str(n.category), str(n.summary), str(n.content), str(n.imageUrl), str(n.authorName), str(n.authorRole), String(Boolean(n.flaggedForDeletion)), str(n.flaggedBy), str(n.flagReason), formatTs(n.createdAt), formatTs(n.updatedAt)];
    })
  );

  var posts = snapshot.communityPosts || [];
  writeTableSheet(
    ss,
    'Community_Posts',
    ['ID', 'Author UID', 'Author Name', 'Author IGN', 'Badge', 'Title', 'Caption', 'Image URL', 'Likes', 'Comments', 'Created At', 'Updated At'],
    posts.map(function (p) {
      return [str(p.id), str(p.authorUid), str(p.authorName), str(p.authorIgn), str(p.authorBadge), str(p.title), str(p.caption), str(p.imageUrl), num(p.likesCount), num(p.commentsCount), formatTs(p.createdAt), formatTs(p.updatedAt)];
    })
  );

  var postCommentsMap = snapshot.postComments || {};
  var commentRows = [];
  Object.keys(postCommentsMap).forEach(function (postId) {
    (postCommentsMap[postId] || []).forEach(function (c) {
      commentRows.push([str(postId), str(c.id), str(c.authorUid), str(c.authorName), str(c.authorBadge), str(c.text), formatTs(c.createdAt)]);
    });
  });
  writeTableSheet(ss, 'Post_Comments', ['Post ID', 'Comment ID', 'Author UID', 'Author Name', 'Badge', 'Text', 'Created At'], commentRows);

  var reports = snapshot.reports || [];
  writeTableSheet(
    ss,
    'Reports',
    ['ID', 'Post ID', 'Post Title', 'Post Author', 'Reporter UID', 'Reporter Name', 'Reason', 'Status', 'Resolved By', 'Created At', 'Updated At'],
    reports.map(function (r) {
      return [str(r.id), str(r.postId), str(r.postTitle), str(r.postAuthorName), str(r.reporterUid), str(r.reporterName), str(r.reason), str(r.status), str(r.resolvedBy), formatTs(r.createdAt), formatTs(r.updatedAt)];
    })
  );

  var adminApps = snapshot.adminApplications || [];
  writeTableSheet(
    ss,
    'Admin_Applications',
    ['ID', 'Applicant UID', 'Real Name', 'IGN', 'Email', 'Age', 'Country', 'Languages', 'Fluent English', 'Device', 'Desired Admin ID', 'Why Admin', 'Education', 'Experience', 'Hours/Week', 'Scenario Response', 'Status', 'Assigned Role', 'Reviewed By', 'Created At', 'Updated At'],
    adminApps.map(function (a) {
      return [str(a.id), str(a.applicantUid), str(a.realFullName), str(a.ign), str(a.professionalEmail), num(a.age), str(a.country), str(a.languagesSpoken), String(Boolean(a.fluentEnglish)), str(a.primaryDevice), str(a.desiredAdminUsername), str(a.whyAdmin), str(a.education), str(a.moderationExperience), str(a.hoursPerWeek), str(a.scenarioResponse), str(a.status), str(a.assignedRole), str(a.reviewedBy), formatTs(a.createdAt), formatTs(a.updatedAt)];
    })
  );

  var banRequests = snapshot.banRequests || [];
  writeTableSheet(
    ss,
    'Ban_Requests',
    ['ID', 'Target User ID', 'Target IGN', 'Target OC', 'Reason', 'Requested By', 'Role', 'Status', 'Reviewed By', 'Created At', 'Updated At'],
    banRequests.map(function (b) {
      return [str(b.id), str(b.targetUserId), str(b.targetIgn), str(b.targetOcName), str(b.reason), str(b.requestedByName), str(b.requestedByRole), str(b.status), str(b.reviewedBy), formatTs(b.createdAt), formatTs(b.updatedAt)];
    })
  );

  var promoRequests = snapshot.promotionRequests || [];
  writeTableSheet(
    ss,
    'Promotion_Requests',
    ['ID', 'Staff Admin ID', 'Staff Username', 'Current Role', 'Requested Role', 'Justification', 'Status', 'Reviewed By', 'Created At', 'Updated At'],
    promoRequests.map(function (p) {
      return [str(p.id), str(p.staffAdminId), str(p.staffUsername), str(p.currentRole), str(p.requestedRole), str(p.justification), str(p.status), str(p.reviewedBy), formatTs(p.createdAt), formatTs(p.updatedAt)];
    })
  );

  var supportMsgsMap = snapshot.supportMessages || {};
  var supportRows = [];
  Object.keys(supportMsgsMap).forEach(function (threadId) {
    (supportMsgsMap[threadId] || []).forEach(function (m) {
      supportRows.push([str(threadId), str(m.id), str(m.senderType), str(m.senderName), str(m.senderUid), str(m.text), formatTs(m.createdAt)]);
    });
  });
  writeTableSheet(ss, 'Support_Messages', ['Thread ID', 'Message ID', 'Sender Type', 'Sender Name', 'Sender UID', 'Text', 'Created At'], supportRows);

  var auditLogs = snapshot.auditLogs || [];
  writeTableSheet(
    ss,
    'Audit_Logs',
    ['ID', 'Actor Name', 'Actor Role', 'Action', 'Target', 'Details', 'Created At'],
    auditLogs.map(function (l) {
      return [str(l.id), str(l.actorName), str(l.actorRole), str(l.action), str(l.target), str(l.details), formatTs(l.createdAt)];
    })
  );

  if (fullStateJson) {
    writeSystemSnapshotSheet_(ss, stateVersion, fullStateJson);
  }

  appendSyncHistory(ss, eventName, stateVersion, users.length, news.length, posts.length);
  SpreadsheetApp.flush();
}

function writeTableSheet(ss, sheetName, headers, rows) {
  var sheet = ss.getSheetByName(sheetName);
  var isNewSheet = false;
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    isNewSheet = true;
  }

  var safeRows = (rows || []).map(function (r) {
    var fixed = [];
    for (var i = 0; i < headers.length; i++) {
      fixed.push(r && i < r.length ? r[i] : '');
    }
    return fixed;
  });

  var allRows = [headers].concat(safeRows);
  var prevLastRow = sheet.getLastRow();
  var prevLastCol = sheet.getLastColumn();

  sheet.getRange(1, 1, allRows.length, headers.length).setValues(allRows);

  if (prevLastRow > allRows.length) {
    var clearCols = Math.max(headers.length, prevLastCol || headers.length);
    sheet.getRange(allRows.length + 1, 1, prevLastRow - allRows.length, clearCols).clearContent();
  }

  if (isNewSheet || prevLastRow === 0) {
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
}

function appendSyncHistory(ss, eventName, stateVersion, usersCount, newsCount, postsCount) {
  var name = 'Sync_History';
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, 6).setValues([['Synced At', 'Event', 'State Version', 'Users', 'News', 'Community Posts']]);
    sheet.getRange(1, 1, 1, 6).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  sheet.appendRow([new Date().toISOString(), str(eventName), num(stateVersion), num(usersCount), num(newsCount), num(postsCount)]);
  var lastRow = sheet.getLastRow();
  if (lastRow > 501) {
    sheet.deleteRows(2, lastRow - 501);
  }
}

function str(v) {
  if (v === undefined || v === null) return '';
  var s = String(v);
  if (s.length > MAX_CELL_CHARS) s = s.slice(0, MAX_CELL_CHARS);
  if (s.length > 0 && (s.charAt(0) === '=' || s.charAt(0) === '+' || s.charAt(0) === '-' || s.charAt(0) === '@')) {
    return "'" + s;
  }
  return s;
}

function num(v) {
  var n = Number(v);
  return isNaN(n) ? 0 : n;
}

function formatTs(v) {
  if (!v) return '';
  var n = Number(v);
  if (!isNaN(n) && n > 0) return new Date(n).toISOString();
  return str(v);
}

function parseTs(v) {
  if (!v) return Date.now();
  if (typeof v === 'number') return v;
  if (v instanceof Date) return v.getTime();
  var t = Date.parse(String(v));
  return isNaN(t) ? Date.now() : t;
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
