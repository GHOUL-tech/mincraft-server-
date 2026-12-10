/**
 * ============================================================================
 * THE LOST SOLES — GOOGLE SHEETS 2ND DATA SERVER (GOOGLE APPS SCRIPT)
 * Primary Data Server: Firebase Firestore
 * Secondary Data Server: Google Sheets (Full Failover, Auto-Restore & Tables)
 * Target Spreadsheet ID: 1VoD7oh3qo0a2X-qjfyxOqzXge2GnXSniP30bTcbKFEQ
 * ============================================================================
 *
 * HOW TO INSTALL / UPDATE (1 MINUTE):
 * 1. Open your Google Sheet:
 *    https://docs.google.com/spreadsheets/d/1VoD7oh3qo0a2X-qjfyxOqzXge2GnXSniP30bTcbKFEQ/edit
 * 2. Click Extensions -> Apps Script.
 * 3. Select ALL code in Code.gs, delete it, and paste THIS ENTIRE FILE.
 * 4. Click Save (Ctrl+S).
 * 5. In the top toolbar, select "testSetup" and click Run once to grant access.
 * 6. Click Deploy -> Manage deployments -> Edit (pencil icon) ->
 *    Version: "New version" -> Execute as: "Me" -> Who has access: "Anyone" -> Deploy.
 *    (If first time: Deploy -> New deployment -> Web app -> Execute as: Me, Anyone -> Deploy).
 * 7. Copy the Web App URL ending in /exec and keep it in:
 *    - AI Studio Secrets: GOOGLE_SHEETS_APP_SCRIPT_URL
 *    - Vercel Dashboard -> Settings -> Environment Variables: GOOGLE_SHEETS_APP_SCRIPT_URL
 */

var TARGET_SPREADSHEET_ID = '1VoD7oh3qo0a2X-qjfyxOqzXge2GnXSniP30bTcbKFEQ';
var MAX_CELL_CHARS = 45000;
var SYSTEM_SNAPSHOT_SHEET = '_System_Snapshot';

function getTargetSpreadsheet_(optionalId) {
  var idToUse = String(optionalId || '').trim();
  if (idToUse) {
    return SpreadsheetApp.openById(idToUse);
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    return active;
  }
  if (TARGET_SPREADSHEET_ID) {
    return SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
  }
  throw new Error('No target spreadsheet found. Set TARGET_SPREADSHEET_ID or bind to a Google Sheet.');
}

/**
 * Run this once inside Apps Script Editor to authorize permissions and verify tabs.
 * Never overwrites existing saved players, posts, or settings.
 */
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
        emailjsConfigOverride: {
          serviceID: '',
          templateID: '',
          publicKey: '',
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
        supportThreads: [],
        supportMessages: {},
        auditLogs: [],
      },
      'SETUP_VERIFIED',
      Date.now(),
      null,
      true
    );
  }
  Logger.log('SUCCESS! Google Sheets 2nd Data Server ready on: ' + ss.getName() + ' (' + ss.getId() + ')');
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var ss = getTargetSpreadsheet_(params.spreadsheetId);
    var action = String(params.action || 'status').toLowerCase();

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        role: 'secondary-data-server',
        primaryServer: 'firebase',
        stateVersion: getSheetSnapshotVersion_(ss),
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'pull') {
      var expectedSecret = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET') || '';
      if (expectedSecret && String(params.secret || '') !== expectedSecret) {
        return jsonResponse_({ ok: false, error: 'Unauthorized sync secret.' });
      }
      var pulled = readSnapshotFromSpreadsheet_(ss);
      return jsonResponse_({
        ok: true,
        action: 'pull',
        role: 'secondary-data-server',
        primaryServer: 'firebase',
        spreadsheetId: ss.getId(),
        spreadsheetName: ss.getName(),
        stateVersion: Number(pulled.stateVersion || 0),
        snapshot: pulled.snapshot,
        counts: getSnapshotCounts_(pulled.snapshot),
        pulledAt: new Date().toISOString(),
      });
    }

    return jsonResponse_({
      ok: true,
      service: 'the-lost-soles-sheets-data-server',
      version: '2.0',
      role: 'secondary-data-server',
      primaryServer: 'firebase',
      supportsPull: true,
      supportsFastDiff: true,
      stateVersion: getSheetSnapshotVersion_(ss),
      spreadsheetId: ss.getId(),
      spreadsheetName: ss.getName(),
      sheetsCount: ss.getSheets().length,
      counts: getSpreadsheetCounts_(ss),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      service: 'the-lost-soles-sheets-data-server',
      error: err && err.message ? err.message : String(err),
      timestamp: new Date().toISOString(),
    });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(20000)) {
      return jsonResponse_({ ok: false, error: 'Spreadsheet busy (lock timeout). Please retry.' });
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
      return jsonResponse_({ ok: false, error: 'Invalid JSON payload: ' + parseErr.message });
    }

    var expectedSecret = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET') || '';
    if (expectedSecret && String(payload.secret || '') !== expectedSecret) {
      return jsonResponse_({ ok: false, error: 'Unauthorized sync secret.' });
    }

    var ss = getTargetSpreadsheet_(payload.spreadsheetId);
    var action = String(payload.action || 'push').toLowerCase();

    if (action === 'ping' || action === 'status') {
      return jsonResponse_({
        ok: true,
        service: 'the-lost-soles-sheets-data-server',
        version: '2.0',
        role: 'secondary-data-server',
        primaryServer: 'firebase',
        supportsPull: true,
        stateVersion: getSheetSnapshotVersion_(ss),
        spreadsheetId: ss.getId(),
        spreadsheetName: ss.getName(),
        counts: getSpreadsheetCounts_(ss),
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'pull') {
      var pulled = readSnapshotFromSpreadsheet_(ss);
      return jsonResponse_({
        ok: true,
        action: 'pull',
        role: 'secondary-data-server',
        primaryServer: 'firebase',
        spreadsheetId: ss.getId(),
        spreadsheetName: ss.getName(),
        stateVersion: Number(pulled.stateVersion || 0),
        snapshot: pulled.snapshot,
        counts: getSnapshotCounts_(pulled.snapshot),
        pulledAt: new Date().toISOString(),
      });
    }

    if (action !== 'push') {
      return jsonResponse_({ ok: false, error: 'Unknown action: ' + action });
    }

    var snapshot = payload.snapshot || {};
    var fullStateJson = typeof payload.fullStateJson === 'string' ? payload.fullStateJson : '';
    var eventName = String(payload.event || 'SYNC');
    var stateVersion = Number(payload.stateVersion || Date.now());
    var forceOverwrite = Boolean(payload.forceOverwrite);

    // Protect non-empty Data Server against accidental empty cold-start writes
    if (!forceOverwrite && isSnapshotEmpty_(snapshot) && spreadsheetHasSavedRecords_(ss)) {
      var existing = readSnapshotFromSpreadsheet_(ss);
      return jsonResponse_({
        ok: true,
        skippedOverwrite: true,
        reason: 'Protected existing Google Sheets Data Server records from empty cold-start overwrite.',
        spreadsheetId: ss.getId(),
        stateVersion: Number(existing.stateVersion || stateVersion),
        counts: getSnapshotCounts_(existing.snapshot),
        syncedAt: new Date().toISOString(),
      });
    }

    var writeStats = syncSnapshotToSpreadsheet_(
      ss,
      snapshot,
      eventName,
      stateVersion,
      fullStateJson,
      forceOverwrite
    );

    return jsonResponse_({
      ok: true,
      action: 'push',
      role: 'secondary-data-server',
      event: eventName,
      tabsUpdated: writeStats.tabsUpdated,
      spreadsheetId: ss.getId(),
      stateVersion: stateVersion,
      counts: getSnapshotCounts_(snapshot),
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (ignore) {}
  }
}

function hashMatrix_(rows) {
  var text = JSON.stringify(rows);
  var h1 = 2166136261;
  var h2 = 5381;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 = ((h2 << 5) + h2) ^ ch;
  }
  return text.length + ':' + (h1 >>> 0).toString(36) + ':' + (h2 >>> 0).toString(36);
}

function readPreviousTabHashes_(ss) {
  var snapSheet = ss.getSheetByName(SYSTEM_SNAPSHOT_SHEET);
  if (!snapSheet || snapSheet.getLastRow() < 2 || snapSheet.getLastColumn() < 4) {
    return {};
  }
  var raw = String(snapSheet.getRange(2, 4).getValue() || '');
  if (!raw || raw.charAt(0) !== '{') return {};
  try {
    var parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (ignore) {
    return {};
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
  var emailCfg = snapshot.emailjsConfigOverride || {};
  var hasEmailOverride = Boolean(emailCfg.templateID || emailCfg.publicKey);
  return (
    usersLen === 0 &&
    pendingLen === 0 &&
    postsLen === 0 &&
    appsLen === 0 &&
    adminsLen <= 1 &&
    threadsLen === 0 &&
    logsLen === 0 &&
    !hasEmailOverride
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
    getSheetRowCount_(ss, 'Support_Threads') > 1 ||
    getSheetRowCount_(ss, 'Audit_Logs') > 1
  );
}

function writeSystemSnapshotSheet_(ss, stateVersion, fullStateJson, tabHashes) {
  var sheet = ss.getSheetByName(SYSTEM_SNAPSHOT_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(SYSTEM_SNAPSHOT_SHEET);
  }
  var hashesJson = JSON.stringify(tabHashes || {});
  var chunks = [];
  if (fullStateJson) {
    for (var i = 0; i < fullStateJson.length; i += MAX_CELL_CHARS) {
      chunks.push([
        String(stateVersion || Date.now()),
        chunks.length,
        fullStateJson.slice(i, i + MAX_CELL_CHARS),
        chunks.length === 0 ? hashesJson : '',
      ]);
    }
  }
  if (chunks.length === 0) {
    chunks.push([String(stateVersion || Date.now()), 0, '', hashesJson]);
  }

  var rows = [['stateVersion', 'chunkIndex', 'chunkData', 'tabHashesJson']].concat(chunks);
  var prevLastRow = sheet.getLastRow();
  sheet.getRange(1, 1, rows.length, 4).setValues(rows);
  if (prevLastRow > rows.length) {
    sheet.getRange(rows.length + 1, 1, prevLastRow - rows.length, 4).clearContent();
  }
}

function readSnapshotFromSpreadsheet_(ss) {
  // 1. Prefer lossless chunked JSON snapshot (preserves password hashes, likes, EmailJS config, uploadedImages)
  var snapSheet = ss.getSheetByName(SYSTEM_SNAPSHOT_SHEET);
  if (snapSheet && snapSheet.getLastRow() >= 2) {
    var colCount = Math.min(3, Math.max(1, snapSheet.getLastColumn()));
    if (colCount >= 3) {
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
  }

  // 2. Reconstruct cleanly from the structured Google Sheets tables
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
  var emailjsConfigOverride = {
    serviceID: String(cfgMap['emailjsServiceId'] || ''),
    templateID: String(cfgMap['emailjsTemplateId'] || ''),
    publicKey: String(cfgMap['emailjsPublicKey'] || ''),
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
      createdAt: parseTs_(r['Created At']),
      updatedAt: parseTs_(r['Updated At']),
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
      createdAt: parseTs_(r['Created At']),
      updatedAt: parseTs_(r['Updated At']),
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
      createdAt: parseTs_(r['Created At']),
      updatedAt: parseTs_(r['Updated At']),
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
      createdAt: parseTs_(r['Created At']),
      updatedAt: parseTs_(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var communityPosts = readTableObjects_(ss, 'Community_Posts').map(function (r) {
    var likesBy = [];
    if (r['Likes By JSON']) {
      try {
        var parsedLikes = JSON.parse(String(r['Likes By JSON']));
        if (Array.isArray(parsedLikes)) likesBy = parsedLikes;
      } catch (ignore) {}
    }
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
      likesBy: likesBy,
      createdAt: parseTs_(r['Created At']),
      updatedAt: parseTs_(r['Updated At']),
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
      createdAt: parseTs_(r['Created At']),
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
      createdAt: parseTs_(r['Created At']),
      updatedAt: parseTs_(r['Updated At']),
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
      createdAt: parseTs_(r['Created At']),
      updatedAt: parseTs_(r['Updated At']),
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
      createdAt: parseTs_(r['Created At']),
      updatedAt: parseTs_(r['Updated At']),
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
      createdAt: parseTs_(r['Created At']),
      updatedAt: parseTs_(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var supportThreads = readTableObjects_(ss, 'Support_Threads').map(function (r) {
    return {
      id: String(r['Thread ID'] || ''),
      playerUid: String(r['Player UID'] || ''),
      playerName: String(r['Player Name'] || 'Player'),
      playerIgn: String(r['Player IGN'] || ''),
      lastMessage: String(r['Last Message'] || ''),
      unreadByAdmin: String(r['Unread By Admin']) === 'true',
      createdAt: parseTs_(r['Created At']),
      updatedAt: parseTs_(r['Updated At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var supportMessages = {};
  var threadMap = {};
  supportThreads.forEach(function (t) { threadMap[t.id] = t; });
  readTableObjects_(ss, 'Support_Messages').forEach(function (r) {
    var threadId = String(r['Thread ID'] || '');
    var msgId = String(r['Message ID'] || '');
    if (!threadId || !msgId) return;
    if (!supportMessages[threadId]) supportMessages[threadId] = [];
    var createdAt = parseTs_(r['Created At']);
    supportMessages[threadId].push({
      id: msgId,
      senderUid: String(r['Sender UID'] || ''),
      senderName: String(r['Sender Name'] || ''),
      senderType: String(r['Sender Type'] || 'player'),
      text: String(r['Text'] || ''),
      createdAt: createdAt,
    });
    if (!threadMap[threadId]) {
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
    }
  });
  supportThreads = Object.keys(threadMap).map(function (k) { return threadMap[k]; });

  var auditLogs = readTableObjects_(ss, 'Audit_Logs').map(function (r) {
    return {
      id: String(r['ID'] || ''),
      actorUid: '',
      actorName: String(r['Actor Name'] || ''),
      actorRole: String(r['Actor Role'] || ''),
      action: String(r['Action'] || ''),
      target: String(r['Target'] || ''),
      details: String(r['Details'] || ''),
      createdAt: parseTs_(r['Created At']),
    };
  }).filter(function (x) { return Boolean(x.id); });

  var hasData =
    users.length > 0 ||
    pendingUsers.length > 0 ||
    communityPosts.length > 0 ||
    admins.length > 1 ||
    auditLogs.length > 0 ||
    Boolean(emailjsConfigOverride.templateID);

  return {
    stateVersion: hasData ? Date.now() : 0,
    snapshot: {
      stateVersion: hasData ? Date.now() : 0,
      serverConfigPublic: serverConfigPublic,
      serverConfigPrivate: serverConfigPrivate,
      emailjsConfigOverride: emailjsConfigOverride,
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

function syncSnapshotToSpreadsheet_(ss, snapshot, eventName, stateVersion, fullStateJson, forceWrite) {
  var prevHashes = forceWrite ? {} : readPreviousTabHashes_(ss);
  var nextHashes = {};
  var tabsUpdated = 0;

  function syncTab(sheetName, headers, rows) {
    var safeRows = (rows || []).map(function (r) {
      var fixed = [];
      for (var i = 0; i < headers.length; i++) {
        fixed.push(r && i < r.length ? r[i] : '');
      }
      return fixed;
    });
    var allRows = [headers].concat(safeRows);
    var h = hashMatrix_(allRows);
    nextHashes[sheetName] = h;

    var existingSheet = ss.getSheetByName(sheetName);
    if (!forceWrite && existingSheet && prevHashes[sheetName] === h && existingSheet.getLastRow() === allRows.length) {
      return;
    }
    writeTableSheet_(ss, existingSheet, sheetName, headers, allRows);
    tabsUpdated++;
  }

  var pub = snapshot.serverConfigPublic || {};
  var priv = snapshot.serverConfigPrivate || {};
  var emailCfg = snapshot.emailjsConfigOverride || {};
  syncTab(
    'Server_Config',
    ['Key', 'Value', 'Updated At', 'Updated By'],
    [
      ['serverOnline', String(Boolean(pub.serverOnline)), formatTs_(pub.updatedAt), str_(pub.updatedBy)],
      ['onlinePlayers', num_(pub.onlinePlayers), formatTs_(pub.updatedAt), str_(pub.updatedBy)],
      ['maxPlayers', num_(pub.maxPlayers || 100), formatTs_(pub.updatedAt), str_(pub.updatedBy)],
      ['recruitmentOpen', String(Boolean(pub.recruitmentOpen)), formatTs_(pub.updatedAt), str_(pub.updatedBy)],
      ['motd', str_(pub.motd), formatTs_(pub.updatedAt), str_(pub.updatedBy)],
      ['serverIp', str_(priv.serverIp), formatTs_(priv.updatedAt), 'System'],
      ['serverPort', str_(priv.serverPort || '25565'), formatTs_(priv.updatedAt), 'System'],
      ['serverVersion', str_(priv.serverVersion), formatTs_(priv.updatedAt), 'System'],
      ['emailjsServiceId', str_(emailCfg.serviceID), formatTs_(pub.updatedAt), 'Admin'],
      ['emailjsTemplateId', str_(emailCfg.templateID), formatTs_(pub.updatedAt), 'Admin'],
      ['emailjsPublicKey', str_(emailCfg.publicKey), formatTs_(pub.updatedAt), 'Admin'],
    ]
  );

  var pendingUsers = snapshot.pendingUsers || [];
  syncTab(
    'Pending_Users',
    ['ID', 'OC Name', 'IGN', 'Email', 'Age', 'Gender', 'Country', 'Status', 'Reviewed By', 'Created At', 'Updated At'],
    pendingUsers.map(function (p) {
      return [str_(p.id), str_(p.ocName), str_(p.ign), str_(p.email), num_(p.age), str_(p.gender), str_(p.country), str_(p.status), str_(p.reviewedBy), formatTs_(p.createdAt), formatTs_(p.updatedAt)];
    })
  );

  var users = snapshot.users || [];
  syncTab(
    'Users',
    ['ID', 'OC Name', 'IGN', 'Email', 'Age', 'Gender', 'Country', 'Server Code', 'Server IP', 'Status', 'Ban Reason', 'Banned By', 'Approved By', 'Created At', 'Updated At'],
    users.map(function (u) {
      return [str_(u.id), str_(u.ocName), str_(u.ign), str_(u.email), num_(u.age), str_(u.gender), str_(u.country), str_(u.serverCode), str_(u.serverIp), str_(u.status), str_(u.banReason), str_(u.bannedBy), str_(u.approvedBy), formatTs_(u.createdAt), formatTs_(u.updatedAt)];
    })
  );

  var admins = snapshot.admins || [];
  syncTab(
    'Admins',
    ['Admin ID', 'Username', 'Email', 'Role', 'Slot Index', 'Active', 'Created By', 'Created At', 'Updated At'],
    admins.map(function (a) {
      return [str_(a.adminId), str_(a.username), str_(a.email), str_(a.role), num_(a.slotIndex), String(Boolean(a.active)), str_(a.createdBy), formatTs_(a.createdAt), formatTs_(a.updatedAt)];
    })
  );

  var news = snapshot.news || [];
  syncTab(
    'News',
    ['ID', 'Title', 'Category', 'Summary', 'Content', 'Image URL', 'Author Name', 'Author Role', 'Flagged For Deletion', 'Flagged By', 'Flag Reason', 'Created At', 'Updated At'],
    news.map(function (n) {
      return [str_(n.id), str_(n.title), str_(n.category), str_(n.summary), str_(n.content), str_(n.imageUrl), str_(n.authorName), str_(n.authorRole), String(Boolean(n.flaggedForDeletion)), str_(n.flaggedBy), str_(n.flagReason), formatTs_(n.createdAt), formatTs_(n.updatedAt)];
    })
  );

  var posts = snapshot.communityPosts || [];
  syncTab(
    'Community_Posts',
    ['ID', 'Author UID', 'Author Name', 'Author IGN', 'Badge', 'Title', 'Caption', 'Image URL', 'Likes', 'Comments', 'Likes By JSON', 'Created At', 'Updated At'],
    posts.map(function (p) {
      var likesJson = Array.isArray(p.likesBy) ? JSON.stringify(p.likesBy) : '[]';
      return [str_(p.id), str_(p.authorUid), str_(p.authorName), str_(p.authorIgn), str_(p.authorBadge), str_(p.title), str_(p.caption), str_(p.imageUrl), num_(p.likesCount), num_(p.commentsCount), str_(likesJson), formatTs_(p.createdAt), formatTs_(p.updatedAt)];
    })
  );

  var postCommentsMap = snapshot.postComments || {};
  var commentRows = [];
  Object.keys(postCommentsMap).forEach(function (postId) {
    (postCommentsMap[postId] || []).forEach(function (c) {
      commentRows.push([str_(postId), str_(c.id), str_(c.authorUid), str_(c.authorName), str_(c.authorBadge), str_(c.text), formatTs_(c.createdAt)]);
    });
  });
  syncTab('Post_Comments', ['Post ID', 'Comment ID', 'Author UID', 'Author Name', 'Badge', 'Text', 'Created At'], commentRows);

  var reports = snapshot.reports || [];
  syncTab(
    'Reports',
    ['ID', 'Post ID', 'Post Title', 'Post Author', 'Reporter UID', 'Reporter Name', 'Reason', 'Status', 'Resolved By', 'Created At', 'Updated At'],
    reports.map(function (r) {
      return [str_(r.id), str_(r.postId), str_(r.postTitle), str_(r.postAuthorName), str_(r.reporterUid), str_(r.reporterName), str_(r.reason), str_(r.status), str_(r.resolvedBy), formatTs_(r.createdAt), formatTs_(r.updatedAt)];
    })
  );

  var adminApps = snapshot.adminApplications || [];
  syncTab(
    'Admin_Applications',
    ['ID', 'Applicant UID', 'Real Name', 'IGN', 'Email', 'Age', 'Country', 'Languages', 'Fluent English', 'Device', 'Desired Admin ID', 'Why Admin', 'Education', 'Experience', 'Hours/Week', 'Scenario Response', 'Status', 'Assigned Role', 'Reviewed By', 'Created At', 'Updated At'],
    adminApps.map(function (a) {
      return [str_(a.id), str_(a.applicantUid), str_(a.realFullName), str_(a.ign), str_(a.professionalEmail), num_(a.age), str_(a.country), str_(a.languagesSpoken), String(Boolean(a.fluentEnglish)), str_(a.primaryDevice), str_(a.desiredAdminUsername), str_(a.whyAdmin), str_(a.education), str_(a.moderationExperience), str_(a.hoursPerWeek), str_(a.scenarioResponse), str_(a.status), str_(a.assignedRole), str_(a.reviewedBy), formatTs_(a.createdAt), formatTs_(a.updatedAt)];
    })
  );

  var banRequests = snapshot.banRequests || [];
  syncTab(
    'Ban_Requests',
    ['ID', 'Target User ID', 'Target IGN', 'Target OC', 'Reason', 'Requested By', 'Role', 'Status', 'Reviewed By', 'Created At', 'Updated At'],
    banRequests.map(function (b) {
      return [str_(b.id), str_(b.targetUserId), str_(b.targetIgn), str_(b.targetOcName), str_(b.reason), str_(b.requestedByName), str_(b.requestedByRole), str_(b.status), str_(b.reviewedBy), formatTs_(b.createdAt), formatTs_(b.updatedAt)];
    })
  );

  var promoRequests = snapshot.promotionRequests || [];
  syncTab(
    'Promotion_Requests',
    ['ID', 'Staff Admin ID', 'Staff Username', 'Current Role', 'Requested Role', 'Justification', 'Status', 'Reviewed By', 'Created At', 'Updated At'],
    promoRequests.map(function (p) {
      return [str_(p.id), str_(p.staffAdminId), str_(p.staffUsername), str_(p.currentRole), str_(p.requestedRole), str_(p.justification), str_(p.status), str_(p.reviewedBy), formatTs_(p.createdAt), formatTs_(p.updatedAt)];
    })
  );

  var supportThreads = snapshot.supportThreads || [];
  syncTab(
    'Support_Threads',
    ['Thread ID', 'Player UID', 'Player Name', 'Player IGN', 'Last Message', 'Unread By Admin', 'Created At', 'Updated At'],
    supportThreads.map(function (t) {
      return [str_(t.id), str_(t.playerUid), str_(t.playerName), str_(t.playerIgn), str_(t.lastMessage), String(Boolean(t.unreadByAdmin)), formatTs_(t.createdAt), formatTs_(t.updatedAt)];
    })
  );

  var supportMsgsMap = snapshot.supportMessages || {};
  var supportRows = [];
  Object.keys(supportMsgsMap).forEach(function (threadId) {
    (supportMsgsMap[threadId] || []).forEach(function (m) {
      supportRows.push([str_(threadId), str_(m.id), str_(m.senderType), str_(m.senderName), str_(m.senderUid), str_(m.text), formatTs_(m.createdAt)]);
    });
  });
  syncTab('Support_Messages', ['Thread ID', 'Message ID', 'Sender Type', 'Sender Name', 'Sender UID', 'Text', 'Created At'], supportRows);

  var auditLogs = snapshot.auditLogs || [];
  syncTab(
    'Audit_Logs',
    ['ID', 'Actor Name', 'Actor Role', 'Action', 'Target', 'Details', 'Created At'],
    auditLogs.map(function (l) {
      return [str_(l.id), str_(l.actorName), str_(l.actorRole), str_(l.action), str_(l.target), str_(l.details), formatTs_(l.createdAt)];
    })
  );

  writeSystemSnapshotSheet_(ss, stateVersion, fullStateJson, nextHashes);
  appendSyncHistory_(ss, eventName, stateVersion, users.length, news.length, posts.length, tabsUpdated);
  SpreadsheetApp.flush();

  return { tabsUpdated: tabsUpdated };
}

function writeTableSheet_(ss, existingSheet, sheetName, headers, allRows) {
  var sheet = existingSheet;
  var isNewSheet = false;
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    isNewSheet = true;
  }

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

function appendSyncHistory_(ss, eventName, stateVersion, usersCount, newsCount, postsCount, tabsUpdated) {
  var name = 'Sync_History';
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, 7).setValues([['Synced At', 'Event', 'State Version', 'Users', 'News', 'Community Posts', 'Tabs Updated']]);
    sheet.getRange(1, 1, 1, 7).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  sheet.appendRow([new Date().toISOString(), str_(eventName), num_(stateVersion), num_(usersCount), num_(newsCount), num_(postsCount), num_(tabsUpdated)]);
  var lastRow = sheet.getLastRow();
  if (lastRow > 501) {
    sheet.deleteRows(2, lastRow - 501);
  }
}

function str_(v) {
  if (v === undefined || v === null) return '';
  var s = String(v);
  if (s.length > MAX_CELL_CHARS) s = s.slice(0, MAX_CELL_CHARS);
  if (s.length > 0 && (s.charAt(0) === '=' || s.charAt(0) === '+' || s.charAt(0) === '-' || s.charAt(0) === '@')) {
    return "'" + s;
  }
  return s;
}

function num_(v) {
  var n = Number(v);
  return isNaN(n) ? 0 : n;
}

function formatTs_(v) {
  if (!v) return '';
  var n = Number(v);
  if (!isNaN(n) && n > 0) return new Date(n).toISOString();
  return str_(v);
}

function parseTs_(v) {
  if (!v) return Date.now();
  if (typeof v === 'number') return v;
  if (v instanceof Date) return v.getTime();
  var t = Date.parse(String(v));
  return isNaN(t) ? Date.now() : t;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
