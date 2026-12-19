// noinspection EqualityComparisonWithCoercionJS,HtmlRequiredAltAttribute,ExceptionCaughtLocallyJS,JSDuplicatedDeclaration

/** @type {string} */
var LAHEE_URL;
/** @type {LaheeInfoResponse} */
var lahee_data;
/** @type {LaheeUserData} */
var lahee_current_user;
/** @type {LaheeGameData} */
var lahee_current_game;
/** @type {LaheeAchievementData} */
var lahee_current_achievement;
/** @type {number} */
var lahee_last_audio = Date.now();
var lahee_popup;
var lahee_popup_2;
/** @type {Array.<Tooltip>} */
var tooltipList;
var lahee_edit_code_note_list = [];
var lahee_current_page;

function lahee_set_loading(n) {
    document.getElementById("loading_progress").value = n;
}

function lahee_init() {
    lahee_settings_load();
    lahee_settings_apply();

    if (Notification.permission == "default") {
        Notification.requestPermission().then(p => console.log("Notification permission: " + p));
    }
    lahee_audio_play("540121__jj_om__blank-sound.ogg");

    lahee_split_init_library();

    lahee_set_loading(1);

    LAHEE_URL = "http://" + window.location.host + "/dorequest.php";
    lahee_request("r=laheeinfo&extended_data=" + lahee_should_get_extended_data()).then(lahee_init_done).catch(lahee_init_error);
}

function lahee_split_init_library() {
    try {
        var saved_sizes = localStorage.getItem("lahee_setting_split_sizes");
        if (saved_sizes) {
            saved_sizes = JSON.parse(saved_sizes);
        } else {
            saved_sizes = [75, 25];
        }
        // noinspection JSUnresolvedReference
        Split(["#achievement_grid", "#achievement_details"], {
            sizes: saved_sizes,
            onDragEnd: function (sizes) {
                var s = JSON.stringify(sizes);
                localStorage.setItem("lahee_setting_split_sizes", s);
                document.getElementById("lahee_setting_split_sizes").value = s;
            }
        });
    } catch (e) {
        console.error("Error with split.js library", e);
    }
}

/**
 * @param e {string|Error}
 */
function lahee_init_error(e) {
    console.error(e);
    document.getElementById("page_loading").innerHTML = `
        <p>An error has occurred while trying to load data.</p>
        <p><small>${e}</small></p>
        <p><input type="button" value="Retry" class="btn btn-primary" onclick="window.location.reload();" /></p>
    `;
}

/**
 * @param request {string}
 * @returns {Promise<string>}
 */
async function lahee_request(request) {
    console.log("Requesting: " + request);
    return new Promise((resolve, reject) => {
        fetch(LAHEE_URL, {
            body: request,
            method: "POST"
        }).then(resp => {
            if (!resp.ok) {
                return Promise.reject("Network request failed: " + resp.status);
            }
            return resp;
        }).then(resp => {
            return resp.json()
        }).then(data => {
            console.log(data);
            resolve(data)
        }).catch(err => reject(err));
    });
}

/**
 * @param page {string}
 */
function lahee_set_page(page) {
    for (var p of document.getElementsByClassName("lahee-page")) {
        p.style.display = "none";
    }
    for (var p of document.getElementsByClassName("page-controls")) {
        p.style.display = "none";
    }
    document.getElementById(page).style.display = "block";
    for (var c of document.getElementsByClassName(page + "_controls")) {
        c.style.display = "block";
    }
    lahee_current_page = page;
}

/**
 * @param res {string}
 */
function lahee_init_done(res) {

    try {
        if (!res.Success && res.Error) {
            throw new Error(res.Error);
        }
        lahee_set_loading(2);

        lahee_data = new LaheeInfoResponse(res);

        if (lahee_data.notifications?.length > 0) {
            document.getElementById("server_side_notifications").innerHTML = lahee_data.notifications.join("<br />");
            bootstrap.Toast.getOrCreateInstance(document.getElementById("toast_notifications")).show();
        }

        if (lahee_data.users.length == 0) {
            document.getElementById("page_loading").innerHTML = "No user data is registered on LAHEE. Connect your emulator and create user data before attempting to use the web UI.";
            return;
        }
        if (lahee_data.games.length == 0) {
            document.getElementById("page_loading").innerHTML = "No game data is registered on LAHEE. Register games and achievements first before attempting to use the web UI. See readme for more information.";
            return;
        }

        lahee_data.users.sort(function (a, b) {
            return a.UserName.localeCompare(b.UserName);
        });
        lahee_data.games.sort(function (a, b) {
            return a.Title.localeCompare(b.Title);
        });

        document.getElementById("lahee_version").innerText = lahee_data.version;

        var users = "";
        for (var user of lahee_data.users) {
            users += "<option value='" + user.ID + "'>" + user.UserName + "</option>";
        }
        document.getElementById("user_select").innerHTML = users;

        lahee_live_ticker_connect();
        lahee_set_loading(3);

        setTimeout(function () {
            try {
                lahee_set_loading(4);
                document.getElementById("main_nav").style.visibility = "visible";
                document.getElementById("main_data_selector").style.visibility = "visible";
                lahee_build_game_selector(false);
                lahee_autoselect_based_on_most_recent_achievement();
                lahee_build_game_selector(true);
                lahee_set_loading(5);
                lahee_change_game();
                lahee_records_change_selected();
                lahee_set_extended_display();
                lahee_set_page("page_achievements");
            } catch (e) {
                lahee_init_error(e);
            }
        }, 1000);
    } catch (e) {
        lahee_init_error(e);
    }
}

/**
 * @param [event] {?LaheeLivePingEvent}
 */
function lahee_update_game_status(event) {
    lahee_request("r=laheeuserinfo&user=" + lahee_current_user.UserName + "&gameid=" + lahee_current_game.ID).then(function (res) {
        var userinfo = new LaheeUserResponse(lahee_current_user.GameData[lahee_current_game.ID], res);
        var msg;

        if (userinfo.current_game_id == lahee_current_game.ID) {
            var last_ping_diff = new Date() - (userinfo.last_ping ?? userinfo.last_play);
            if (last_ping_diff < 600_000) {
                msg = userinfo.game_status + "\nPlaytime: " + userinfo.play_time.toStringWithoutMs();
            } else {
                msg = "Game last played: " + TimeSpan.fromMilliseconds(last_ping_diff).toShortString() + " ago";
            }
        } else {
            msg = "Not currently playing " + lahee_current_game.Title + ".";
        }
        document.getElementById("status_text").innerText = msg;

        if (!lahee_current_user.GameData[lahee_current_game.ID]) {
            lahee_current_user.GameData[lahee_current_game.ID] = new LaheeUserGameData(lahee_current_user, null); // temporarily create a virtual object not synced to the server, so we can display achievements
        }
        lahee_current_user.GameData[lahee_current_game.ID].Achievements = userinfo.achievements;

        if (event?.pingType != LaheePingType.Time) {
            lahee_build_achievements(lahee_current_user, lahee_current_game);
        }
    });
}

function lahee_change_game() {
    var user = lahee_data.getUserById(document.getElementById("user_select").value);
    var game = lahee_data.getGameById(document.getElementById("game_select").value);

    if (!user || !game) {
        console.error("Can't switch to undefined user/game: " + user?.ID + "," + game?.ID);
        return;
    }

    if (!user.AllowUse) {
        alert("An error occurred while trying to load save data for this user. Check LAHEE log files.");
        return;
    }

    var prev_user_id = lahee_current_user?.ID;

    lahee_current_user = user;
    lahee_current_game = game;

    document.getElementById("user_avatar").src = "../UserPic/" + user.UserName + ".png";
    document.getElementById("game_avatar").src = lahee_check_and_fix_resource_url(game.ImageIconURL);

    lahee_build_achievements(user, game);
    lahee_records_build_select(user, game);
    lahee_records_change_selected();
    lahee_update_game_status();
    if (prev_user_id != user.ID || lahee_current_page == "page_stats") {
        console.log("User changed (or first load), updating stats");
        lahee_create_stats(user);
    }
}

function lahee_autoselect_based_on_most_recent_achievement() {
    var last_user;
    var last_game;
    var last_time = 0;

    for (var u of lahee_data.users) {
        for (var ua of u.getAllAchievements()) {
            var time = ua.getLaterAchieveDate();
            if (time && time > last_time) {
                last_user = u;
                last_game = ua.getAchievementData()?.getGameData();
                last_time = time;
            }
        }
    }

    if (last_user != null && last_game != null) {
        document.getElementById("user_select").value = last_user.ID;
        document.getElementById("game_select").value = last_game.ID;
        console.log("Latest Achievement was from " + last_time + " from UID " + last_user + " in " + last_game);
    } else {
        console.warn("Could not find the most recent achievement");
    }
}

/**
 * @param user {LaheeUserData}
 * @param game {LaheeGameData}
 */
function lahee_build_achievements(user, game) {

    var ug = user.getUserGameData(game);

    var sort = document.getElementById("sort_select").value;
    var filter = document.getElementById("filter").value;
    var arr = game.getAllAchievements();

    if (filter) {
        filter = filter.toLowerCase();
        arr = arr.filter(a => {
            return a.Title.toLowerCase().includes(filter) ||
                a.Description.toLowerCase().includes(filter);
        });
    }
    arr.sort(function (a, b) {
        var ua = ug.getAchievementData(a.ID);
        if (sort == 1) { // locked
            if (!ua.AchieveDate && !ua.AchieveDateSoftcore) {
                return 0;
            }
            return 1;
        } else if (sort == 2) { // unlocked
            if (ua.AchieveDate || ua.AchieveDateSoftcore) {
                return 0;
            }
            return 1;
        } else if (sort == 3) { // missable
            if (ua.AchieveDate || ua.AchieveDateSoftcore) {
                return 1;
            }
            if (a.Type == LaheeAchievementType.missable) {
                return -1;
            }
            return 1;
        } else if (sort == 4) { // flagged
            if (ua.AchieveDate || ua.AchieveDateSoftcore) {
                return 1;
            }
            if (ug?.FlaggedAchievements.includes(a.ID)) {
                return -1;
            }
            return 1;
        } else if (sort == 5) { // points
            return b.Points - a.Points;
        }
    });

    console.log(arr);

    var content = "";
    if (arr.length == 0) {
        content = `<p class="ach_set_header">No achievements were found.</p>`;
    } else if (localStorage.getItem("lahee_setting_ach_grouping") === "true" && game.AchievementSets.length > 1) {
        var rendered_achievement_sets = {};
        for (var set of game.AchievementSets) {
            rendered_achievement_sets[set.Title] = "";
        }
        for (var a of arr) {
            var ua = ug.getAchievementData(a);

            rendered_achievement_sets[a.Set.Title] += lahee_render_achievement(game, ug, a, ua);
        }

        for (var title of Object.keys(rendered_achievement_sets)) {
            if (rendered_achievement_sets[title] != "") {
                content += `
                    <p class="ach_set_header">${title}</p>
                    <div class='ach_grid'>
                        ${rendered_achievement_sets[title]}
                    </div>
                `;
            }
        }
    } else {
        content += "<div class='ach_grid'>";

        for (var a of arr) {
            var ua = ug.getAchievementData(a);

            content += lahee_render_achievement(game, ug, a, ua);
        }

        content += "</div>";
    }


    document.getElementById("achievement_grid").innerHTML = content;

    var pt = 0;
    var max_pt = 0;
    for (var a of arr) {
        var ua = ug.getAchievementData(a);

        if (ua.Status > 0) {
            pt += a.Points;
        }
        max_pt += a.Points;
    }
    var game_point_el = document.getElementById("game_point_progress");
    game_point_el.style.width = max_pt > 0 ? (pt / max_pt * 100) + "%" : 0;
    game_point_el.innerText = max_pt > 0 ? Math.floor(pt / max_pt * 100) + "%" : 0;
    document.getElementById("game_pt").innerText = pt.toLocaleString() + "/" + max_pt.toLocaleString();

    var total_pt = 0;
    lahee_data.getAllAchievements().forEach(a => {
        var ua = user.getAchievementData(a);
        if (ua && ua.Status > LaheeUserAchievementStatus.Locked) {
            total_pt += a.Points;
        }
    });
    document.getElementById("total_pt").innerText = total_pt.toLocaleString();

    document.getElementById("adetail_info").style.display = "block";

    // delete any bootstrap tooltips we may still be hovering on
    if (tooltipList) {
        for (var t of tooltipList) {
            t.dispose();
        }
    }

    // assign bootstrap tooltips
    const tooltipTriggerList = document.querySelectorAll('[data-bs-toggle="tooltip"]');
    tooltipList = [...tooltipTriggerList].map(tooltipTriggerEl => new bootstrap.Tooltip(tooltipTriggerEl, {
        trigger: 'hover'
    }));
}

/**
 * @param game_id {number}
 * @param ach_id {number}
 */
function lahee_select_ach(game_id, ach_id) {
    var ach = lahee_data.getAchievementById(ach_id);

    if (!ach) {
        console.error("AID not found: " + ach_id);
        return;
    }

    var game = ach.getGameData();

    lahee_current_achievement = ach;

    var ugd = lahee_current_user.GameData[game_id];
    var ua = lahee_current_user.getAchievementData(ach);

    document.getElementById("adetail_img").innerHTML = lahee_render_achievement(game, ugd, ach, ua);
    document.getElementById("adetail_title").innerText = ach.Title;
    document.getElementById("adetail_desc").innerText = ach.Description;
    var type = ach.Type ?? "";
    if ((ach.Flags & LaheeAchievementFlags.Unofficial) != 0) {
        type += " (Unofficial)";
    }
    document.getElementById("adetail_type").innerText = type;
    document.getElementById("adetail_score").innerText = ach.Points.toString();

    if (lahee_should_get_extended_data()) {
        var aex = lahee_get_extended_achievement_data(ach.ID);
        document.getElementById("adetail_ex_measured").innerText = (aex?.MeasuredMax ?? 0).toString();
        document.getElementById("adetail_ex_trigger").innerText = (aex?.IsTrigger ? "Yes" : "No");
    }

    var status = "Locked";
    var unlockDate = "Locked";
    var unlockTime = "Locked";
    if (ua) {
        if (ua.Status == LaheeUserAchievementStatus.HardcoreUnlock) {
            status = "Hardcore Unlocked";
        } else if (ua.Status == LaheeUserAchievementStatus.SoftcoreUnlock) {
            status = "Unlocked";
        }
        if (ua.Status != LaheeUserAchievementStatus.Locked) {
            unlockDate = new Intl.DateTimeFormat(undefined, {
                dateStyle: 'short',
                timeStyle: 'short'
            }).format(ua.getAchieveDate());
            unlockTime = ua.getAchievePlaytime().toStringWithoutMs();
        }
    }

    document.getElementById("adetail_status").innerText = status;
    document.getElementById("adetail_unlock").innerText = unlockDate;
    document.getElementById("adetail_unlock_pt").innerText = unlockTime;
    document.getElementById("comment_controls").style.display = "block";

    if (game_id != lahee_current_game.ID) {
        document.getElementById("game_select").value = game_id;
        lahee_change_game();
    }
    lahee_set_page('page_achievements');
    lahee_load_comments(ach_id);
}

function lahee_live_ticker_connect() {
    var socket = new WebSocket("ws://" + (window.location.hostname != "" ? window.location.hostname : "localhost") + ":8001");

    socket.onopen = function () {
        console.log("[LiveTicker] Connection established");
        document.getElementById("status_text").innerText = "LiveTicker: Connected. Waiting for game start.";
    };

    socket.onmessage = function (event) {
        console.log("[LiveTicker] Data received from server: " + event.data);
        lahee_live_ticker_update(JSON.parse(event.data));
    };

    socket.onclose = function (event) {
        if (event.wasClean) {
            console.log("[LiveTicker] Connection closed cleanly, code=" + event.code + " reason=" + event.reason);
        } else {
            console.log("[LiveTicker] Connection died");
        }
        document.getElementById("status_text").innerText = "LiveTicker: Reconnecting...";
        setTimeout(lahee_live_ticker_connect, 5000);
    };

    socket.onerror = function (error) {
        console.log("[LiveTicker] " + error);
    };
}

/**
 * @param data {string}
 */
function lahee_live_ticker_update(data) {
    var event = new LaheeLiveTickerEvent(data);
    if (event.type == "ping") {
        lahee_update_game_status(new LaheeLivePingEvent(data));
    } else if (event.type == "unlock") {
        lahee_live_ticker_unlock(new LaheeLiveUnlockEvent(data));
    } else if (event.type == "notification") {
        lahee_notify(new LaheeLiveNotificationEvent(data));
    } else {
        console.warn("unknown event: " + event.type);
    }
}

/**
 * @param user {LaheeUserData}
 * @param game {LaheeGameData}
 */
function lahee_records_build_select(user, game) {
    var list_html = "";

    var game_leaderboards = game.getAllLeaderboards();
    var has_leaderboards = game_leaderboards.length != 0;

    if (has_leaderboards) {
        for (var le of game_leaderboards) {
            list_html += "<option value='" + le.ID + "'>" + le.Title + "</option>";
        }
    } else {
        list_html += "<option value=''>No entries exist for this game.</option>";
    }

    var lb = document.getElementById("lb_id");
    lb.innerHTML = list_html;
    lb.disabled = !has_leaderboards;

    var lt = document.getElementById("lb_table");
    lt.style.display = has_leaderboards ? "table" : "none";
}

function lahee_records_change_selected() {

    var lb_id = document.getElementById("lb_id").value;

    var ul = lahee_current_user.getLeaderboardScoresFor(lb_id);
    var gl = lahee_current_game.getLeaderboard(lb_id);
    if (!gl) {
        console.error("leaderboard not found: " + lb_id);
        return;
    }

    var sort = document.getElementById("leaderboard_sort_select").value;
    for (var i = 0; i < ul.length; i++) {
        ul[i]._presort_index = i;
    }
    ul.sort(function (a, b) {
        if (sort == 0) { // best
            return b.Score - a.Score;
        } else if (sort == 1) { // recent
            return b.RecordDate - a.RecordDate;
        }
    });

    var list = "";

    if (ul.length > 0) {
        var format = Intl.DateTimeFormat(undefined, {dateStyle: 'short', timeStyle: 'short'});
        for (var e of ul) {
            list += `
            <tr>
                <td>${e._presort_index + 1}</td>
                <td>${e.Score.toLocaleString()}</td>
                <td>${format.format(e.RecordDate)}</td>
                <td>${e.PlayTime.toStringWithoutMs()}</td>
            </tr>
            `;
        }
    } else {
        list = "<tr><td colspan='4'>No scores recorded.</td></tr>";
    }

    document.getElementById("lb_content").innerHTML = list;
    document.getElementById("lb_desc").innerHTML = gl.Description;
}

/**
 * @param event {LaheeLiveUnlockEvent}
 */
function lahee_live_ticker_unlock(event) {
    var game = lahee_data.getGameById(event.gameId);
    var user = lahee_data.getUserById(event.userId);
    var ug = user?.getUserGameData(game);
    var ach = game.getAchievementById(event.userAchievementData.AchievementID);

    if (game && user && ach) {
        lahee_select_ach(event.gameId, ach.ID);

        if (Notification.permission == "granted") {
            new Notification("Achievement Unlocked!", {
                body: ach.Title + " (" + ach.Points + ")",
                icon: lahee_check_and_fix_resource_url(ach.BadgeURL)
            });

            var count_before = ug.getAllAchievements().filter(a => a.Status != LaheeUserAchievementStatus.Locked).length;
            var total_count = game.getAllAchievements().length;
            var prev_state = ug.getAchievementData(ach.ID)?.Status ?? LaheeUserAchievementStatus.Locked;
            var new_state = event.userAchievementData.Status;

            if (count_before + 1 == total_count && prev_state != new_state && prev_state == LaheeUserAchievementStatus.Locked) {
                new Notification("Game Completed!", {
                    body: total_count + " achievements in \"" + game.Title + "\" after " + event.userAchievementData.getLaterPlaytime().toStringWithHourConversion(),
                    icon: lahee_check_and_fix_resource_url(game.ImageIconURL)
                });
            }
        } else {
            console.warn("Notifications not allowed");
        }

        lahee_audio_play("162482__kastenfrosch__achievement.mp3");
    } else {
        console.error("Failed to map data in lahee_live_ticker_unlock", game, ach, user, ug);
    }
}

/**
 * @param audio {string}
 */
function lahee_audio_play(audio) {
    if (Date.now() < lahee_last_audio + 1000) {
        console.log("not playing audio, too close to previous audio");
        return;
    }
    try {
        var sound = new Audio("sounds/" + audio);
        sound.play().catch(e => console.warn("Failed playing audio", e));
    } catch (e) {
        console.warn("Failed playing audio", e);
    }
    lahee_last_audio = Date.now();
}

/**
 * @param ach_id {number}
 */
function lahee_generate_comment_html(ach_id) {
    var str = "";

    if (lahee_data.comments) {
        var comments = lahee_data.comments.sort(function (a, b) {
            return b.Submitted - a.Submitted;
        });
        for (var c of comments) {
            if (c.AchievementID == ach_id) {
                str += `<div>
                <hr />
                <b>${c.IsLocal ? c.User : "<i>" + c.User + "</i>"}:</b> <a class="small" href="javascript:lahee_delete_comment('${c.LaheeUUID}')">Delete</a><br />
                <p>${c.CommentText.replaceAll("\n", "<br />")}</p>
            </div>
            `;
            }
        }
    }

    return str;
}

/**
 * @param ach_id {number}
 */
function lahee_load_comments(ach_id) {
    var str = lahee_generate_comment_html(ach_id);

    var cc = document.getElementById("comment_container");
    cc.innerHTML = str;
    cc.style.display = str != "" ? "block" : "none";
}


function lahee_show_comment_editor() {
    lahee_popup = new bootstrap.Modal(document.getElementById('writeCommentModal'), {});
    lahee_popup.show();
    var editor = document.getElementById("comment_body");
    editor.value = "";
    setTimeout(function () {
        editor.focus();
    }, 100);
}

function lahee_write_comment() {
    lahee_request("r=laheewritecomment&user=" + lahee_current_user.UserName + "&gameid=" + lahee_current_game.ID + "&aid=" + lahee_current_achievement.ID + "&comment=" + encodeURIComponent(document.getElementById("comment_body").value)).then(function (ret) {
        var result = new LaheeFetchCommentsResponse(ret);
        if (result.Success) {
            lahee_data.comments = result.Comments;
            lahee_load_comments(lahee_current_achievement.ID);
            lahee_popup.hide();
        } else {
            alert("Error occurred while adding comment: " + result.Error);
        }
    }).catch(function (e) {
        console.error(e);
        alert("Error occurred while adding comment: " + e);
    });
}

function lahee_download_comments() {
    document.getElementById("ra_download_btn").disabled = true;
    lahee_request("r=laheefetchcomments&user=" + lahee_current_user.UserName + "&gameid=" + lahee_current_game.ID + "&aid=" + lahee_current_achievement.ID).then(function (ret) {
        document.getElementById("ra_download_btn").disabled = false;
        var result = new LaheeFetchCommentsResponse(ret);
        if (result.Success) {
            lahee_data.comments = result.Comments;
            lahee_load_comments(lahee_current_achievement.ID);
        } else {
            alert("Error occurred while downloading RA data: " + result.Error);
        }
    }).catch(function (e) {
        console.error(e);
        document.getElementById("ra_download_btn").disabled = false;
        alert("Error occurred while downloading RA data: " + e);
    });
}

// noinspection JSUnusedGlobalSymbols
/**
 * @param comment_uuid {string}
 */
function lahee_delete_comment(comment_uuid) {
    if (confirm("Are you sure that you want to delete a comment?")) {
        lahee_request("r=laheedeletecomment&uuid=" + comment_uuid + "&gameid=" + lahee_current_game.ID).then(function (ret) {
            var result = new LaheeFetchCommentsResponse(ret);
            if (result.Success) {
                lahee_data.comments = result.Comments;
                lahee_load_comments(lahee_current_achievement.ID);
            } else {
                alert("Error occurred while deleting comment: " + result.Error);
            }
        }).catch(function (e) {
            console.error(e);
            alert("Error occurred while deleting comment: " + e);
        });
    }
}

function lahee_comment_editor_onkeyup(event) {
    if (event.ctrlKey && event.which == 13) {
        lahee_write_comment();
    } else if (event.which == 17) {
        lahee_popup.hide();
    }
}

function lahee_flag_important() {
    lahee_request("r=laheeflagimportant&user=" + lahee_current_user.UserName + "&gameid=" + lahee_current_game.ID + "&aid=" + lahee_current_achievement.ID).then(function (ret) {
        var result = new LaheeFlagAchievementResponse(ret);
        if (result.Success) {
            lahee_current_user.GameData[lahee_current_game.ID].FlaggedAchievements = result.Flagged;

            lahee_build_achievements(lahee_current_user, lahee_current_game);
            lahee_select_ach(lahee_current_game.ID, lahee_current_achievement.ID);
        } else {
            throw new Error(result.Error);
        }
    }).catch(function (e) {
        console.error(e);
        alert("Error communicating with LAHEE: " + e);
    });
}


/**
 * @param user {LaheeUserData}
 */
function lahee_create_stats(user) {
    if (!user || !user.AllowUse || !user.GameData || Object.keys(user.GameData).length == 0) {
        console.warn("Cannot create stats, no user data");
        document.getElementById("stats_unavailable").style.display = "block";
        document.getElementById("stats_available").style.display = "none";
        return;
    }

    document.getElementById("stats_unavailable").style.display = "none";
    document.getElementById("stats_available").style.display = "block";

    var total_time = 0;
    var game_counts = [0, 0, 0, 0, 0];
    var ach_counts = [0, 0, 0];
    var score_counts = [0, 0, 0];
    var table_str = "";
    var grid_str = "";

    var longest_pt = {id: 0, v: 0};
    var shortest_pt = {id: 0, v: 9999999999999};
    var fastest_100 = {id: 0, v: 9999999999999};
    var slowest_100 = {id: 0, v: 0};
    var fastest_beat = {id: 0, v: 9999999999999};
    var slowest_beat = {id: 0, v: 0};
    var first_play = new Date();

    game_counts[0] = lahee_data.games.length;

    var game_data_list = user.getAllGameData();

    var sort = document.getElementById("stats_sort_select").value;
    game_data_list.sort(function (a, b) {
        if (sort == 1) { // completion%
            return (b.getAllAchievements().length / b.getGameData().getAllAchievements().length) - (a.getAllAchievements().length / a.getGameData().getAllAchievements().length);
        } else if (sort == 2) { // points%
            return (b.getAllAchievements().reduce((sum, ach) => sum + ach.getAchievementData()?.Points ?? 0, 0) / b.getGameData().getAllAchievements().reduce((sum, ach) => sum + ach.Points ?? 0, 0)) - (a.getAllAchievements().reduce((sum, ach) => sum + ach.getAchievementData()?.Points ?? 0, 0) / a.getGameData().getAllAchievements().reduce((sum, ach) => sum + ach.Points ?? 0, 0));
        } else if (sort == 3) { // points maximum
            return b.getAllAchievements().reduce((sum, ach) => sum + ach.getAchievementData()?.Points ?? 0, 0) - (a.getAllAchievements().reduce((sum, ach) => sum + ach.getAchievementData()?.Points ?? 0, 0));
        } else if (sort == 4) { // playtime
            return b.PlayTimeApprox - a.PlayTimeApprox;
        }
    });

    for (var ug of game_data_list) {
        var game = ug.getGameData();
        console.log("Checking: " + game?.Title + "(" + ug.GameID + ")");
        var user_achievement_arr = ug.getAllAchievements();
        /** @type {Array.<LaheeAchievementData>} */
        var game_achievement_arr = game?.getAllAchievements() ?? [];

        var total_achievements = game_achievement_arr.length;
        var hardcore_achievements = user_achievement_arr.filter(a => a.Status == 2).length;
        var softcore_achievements = user_achievement_arr.filter(a => a.Status == 1).length;
        var completion_ids = game_achievement_arr.filter(a => a.Type == LaheeAchievementType.win_condition).map(a => a.ID);

        var playtime_ms = 0;
        if (ug.PlayTimeApprox) {
            playtime_ms = ug.PlayTimeApprox.valueOf();
        }

        if (playtime_ms > longest_pt.v) {
            longest_pt.id = ug.GameID;
            longest_pt.v = playtime_ms;
        }
        if (playtime_ms < shortest_pt.v && playtime_ms > 0) {
            shortest_pt.id = ug.GameID;
            shortest_pt.v = playtime_ms;
        }
        if ((hardcore_achievements + softcore_achievements) >= total_achievements && playtime_ms < fastest_100.v && playtime_ms > 0) {
            fastest_100.id = ug.GameID;
            fastest_100.v = playtime_ms;
        }
        if ((hardcore_achievements + softcore_achievements) >= total_achievements && playtime_ms > slowest_100.v && playtime_ms > 0) {
            slowest_100.id = ug.GameID;
            slowest_100.v = playtime_ms;
        }

        var best_beat = null;
        for (var completion_achievement_id of completion_ids) {
            var ua = ug.Achievements[completion_achievement_id];
            if (ua && ua.Status > 0) {
                var at = ua.getAchievePlaytime();
                if (best_beat == null || best_beat.compareTo(at) > 0) {
                    best_beat = at;
                }
            }
        }

        if (best_beat != null) {
            if (best_beat.valueOf() < fastest_beat.v && best_beat.valueOf() > 0 && playtime_ms > 0) {
                fastest_beat.id = ug.GameID;
                fastest_beat.v = best_beat.valueOf();
            }
            if (best_beat.valueOf() > slowest_beat.v) {
                slowest_beat.id = ug.GameID;
                slowest_beat.v = best_beat.valueOf();
            }
        }

        if (ug.FirstPlay) {
            var this_first_play = new Date(ug.FirstPlay);
            if (this_first_play < first_play) {
                first_play = this_first_play;
            }
        }

        total_time += playtime_ms;

        var status = "";
        var status_icon = 0;

        game_counts[1]++;
        if (user_achievement_arr.filter(a => completion_ids.includes(a.AchievementID) && a.Status > 0).length > 0) {
            status = "Beaten";
            game_counts[2]++;
            status_icon = 1;
        }
        if (hardcore_achievements + softcore_achievements == total_achievements) {
            status = "Completed";
            game_counts[3]++;
            status_icon = 2;
        }
        if (hardcore_achievements == total_achievements) {
            status = "Mastered";
            game_counts[4]++;
            status_icon = 3;
        }

        ach_counts[0] += total_achievements;
        ach_counts[1] += softcore_achievements + hardcore_achievements;
        ach_counts[2] += hardcore_achievements;

        if (game) {
            var game_pt_total = 0;
            var game_pt_hardcore = 0;
            var game_pt_softcore = 0;
            for (var a of game.getAllAchievements()) {
                game_pt_total += a.Points;
                var ua = ug.Achievements[a.ID];
                if (ua && ua.Status > 0) {

                    if (ua.Status == 2) {
                        game_pt_hardcore += a.Points;
                    } else if (ua.Status == 1) {
                        game_pt_softcore += a.Points;
                    }

                    score_counts[ua.Status] += a.Points;
                }

            }

            score_counts[0] += game_pt_total;

            table_str += `
                <tr>
                    <td><img src="${lahee_check_and_fix_resource_url(game.ImageIconURL)}" height="64" width="64" onclick="lahee_jump_to_game();" style="cursor: pointer;"/></td>
                    <td>${game.Title}</td>
                    <td class="text-center">
                        ${softcore_achievements + hardcore_achievements} / ${total_achievements}
                        <div class="progress">
                            <div class="progress-bar bg-hardcore" role="progressbar" style="width: ${hardcore_achievements / total_achievements * 100}%"></div>
                            <div class="progress-bar bg-softcore" role="progressbar" style="width: ${softcore_achievements / total_achievements * 100}%"></div>
                        </div>
                    </td>
                    <td class="text-center">
                        ${(game_pt_softcore + game_pt_hardcore).toLocaleString()} / ${game_pt_total.toLocaleString()}
                        <div class="progress">
                            <div class="progress-bar bg-hardcore" role="progressbar" style="width: ${game_pt_hardcore / game_pt_total * 100}%"></div>
                            <div class="progress-bar bg-softcore" role="progressbar" style="width: ${game_pt_softcore / game_pt_total * 100}%"></div>
                        </div>
                    </td>
                    <td>${status}</td>
                    <td>${ug.FirstPlay.toLocaleString()}</td>
                    <td>${ug.PlayTimeApprox.toStringWithHourConversion()}</td>
                </tr>
            `;

            grid_str += `
                <img src="${lahee_check_and_fix_resource_url(game.ImageIconURL)}" 
                class="game_status_${status_icon}"
                height="64" width="64" 
                onclick="lahee_jump_to_game(${game.ID});" 
                loading="lazy" 
                data-bs-html="true" 
                data-bs-toggle="tooltip" 
                data-bs-title="<b>${game.Title}</b><hr />${status}<br />Playtime: ${ug.PlayTimeApprox.toStringWithHourConversion()}" />
            `;
        }
    }

    lahee_stats_render_game("l", user, longest_pt.id);
    lahee_stats_render_game("s", user, shortest_pt.id);
    lahee_stats_render_game("f1", user, fastest_100.id);
    lahee_stats_render_game("s1", user, slowest_100.id);
    lahee_stats_render_game("fb", user, fastest_beat.id, fastest_beat.v);
    lahee_stats_render_game("sb", user, slowest_beat.id, slowest_beat.v);

    var tt = TimeSpan.fromMilliseconds(total_time);
    document.getElementById("total_time").innerText = tt.toStringWithoutMs() + " (" + Math.floor(tt.totalHours) + "h.)";
    document.getElementById("total_counts").innerText = game_counts.map(n => n.toLocaleString()).join(" / ");
    document.getElementById("total_ach").innerText = ach_counts.map(n => n.toLocaleString()).join(" / ");
    document.getElementById("total_score").innerText = score_counts.map(n => n.toLocaleString()).join(" / ");
    document.getElementById("total_started").innerText = first_play.toLocaleDateString();
    document.getElementById("stats_table").innerHTML = table_str;
    document.getElementById("stats_grid").innerHTML = grid_str;

    lahee_stats_render_milestones(user);
    lahee_stats_render_meta_achievements(user);
}

/**
 * @param suffix {string}
 * @param user {LaheeUserData}
 * @param game_id {number}
 * @param [time] {?number}
 */
function lahee_stats_render_game(suffix, user, game_id, time) {
    var game = lahee_data.getGameById(game_id);
    var ug = user?.GameData[game_id];

    var total_achievements = game?.getAllAchievements().length ?? -1;
    var achievements_softcore = game && ug ? Object.values(ug.Achievements).filter(a => a.Status == 1).reduce((partialSum, a) => partialSum + a, 0) : -2;
    var achievements_hardcore = game && ug ? Object.values(ug.Achievements).filter(a => a.Status == 2).reduce((partialSum, a) => partialSum + a, 0) : -2;
    var status = 0;
    if (total_achievements == achievements_hardcore) {
        status = 2; // mastered
    } else if (total_achievements == achievements_softcore) {
        status = 1; // completed
    }

    var img = document.getElementById("game_img_" + suffix);
    for (var i = 0; i < 4; i++) {
        img.classList.remove("ach_status_" + i);
    }
    img.classList.add("ach_status_" + status);
    img.src = game ? lahee_check_and_fix_resource_url(game.ImageIconURL) : "";

    document.getElementById("game_title_" + suffix).innerText = game ? game.Title : (game_id > 0 ? "Unknown Game: " + game_id : "No Data");
    document.getElementById("game_time_" + suffix).innerText = time ? TimeSpan.fromMilliseconds(time).toStringWithoutMs() : (ug ? ug.PlayTimeApprox.toStringWithoutMs() : "--:--:--");
}

/**
 * @param user {LaheeUserData}
 */
function lahee_stats_render_milestones(user) {
    var all_user_achievements = user.getAllAchievements().filter(a => a.Status != LaheeUserAchievementStatus.Locked).sort(function (a, b) {
        return a.getLaterAchieveDate() - b.getLaterAchieveDate();
    });
    var milestone_html = "";

    const milestones = [1, 2, 5, 10, 15, 20, 25, 50, 100, 123, 150, 200, 250, 300, 350, 400, 450, 500, 600, 666, 700, 777, 800, 900, 1000, 1234, 1337, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 6000, 6666, 7000, 7777, 8000, 9000, 10000];
    for (var i of milestones) {
        if (all_user_achievements[i - 1]) {
            var ua = all_user_achievements[i - 1];

            var game = ua.UserGame.getGameData();
            var ach = ua.getAchievementData();

            milestone_html += `
                <tr>
                    <td><img src="${lahee_check_and_fix_resource_url(game?.ImageIconURL)}" height="64" /></td>
                    <td>${lahee_render_achievement(game, ua.UserGame, ach, ua)}</td>
                    <td>${ach?.Title ?? ("Unknown Achievement: " + ua.AchievementID)}<br /><small>${game?.Title ?? "Unknown Game"}</small></td>
                    <td>${ua.getLaterAchieveDate().toLocaleString()}</td>
                    <td>${ua.getLaterPlaytime().toStringWithoutMs()}</td>
                    <td>#${i}</td>
                </tr>
            `;
        }
    }
    document.getElementById("milestones_table").innerHTML = milestone_html;
}

// object returned from any of the lahee_check_meta_* functions
class LaheeMetaResult {
    /**
     * the achievement that fulfills this meta-achievement
     * @type {LaheeUserAchievementData}
     */
    user_achievement;
    /**
     * the name of the meta-achievement
     * @type {string}
     */
    name;
    /**
     * explanation of the meta-achievement
     * @type {string}
     */
    description;
    /**
     * an array of achievements related to fulfilling the condition
     * @type {?Array.<LaheeUserAchievementData>}
     */
    related_user_achievements;

    constructor(ua, name, description, rel_ua = null) {
        this.user_achievement = ua;
        this.name = name;
        this.description = description;
        this.related_user_achievements = rel_ua;
    }
}

function lahee_stats_render_meta_achievements(user) {
    // any meta functions must return LaheeMetaResult
    var meta_conditions = [
        lahee_check_meta_first,
        lahee_check_meta_nut,
        lahee_check_meta_grind,
        lahee_check_meta_combo
    ];

    var meta_html = "";

    for (var cond of meta_conditions) {
        var meta_data = cond(user);
        if (meta_data) {
            var ua = meta_data.user_achievement;
            var ug = ua.UserGame;
            var game = ua.UserGame.getGameData();
            var ach = ua.getAchievementData();

            var related_html = "";
            for (var related_ua of meta_data.related_user_achievements ?? []) {
                var related_ach = game?.getAchievementById(related_ua.AchievementID);
                related_html += lahee_render_achievement(game, ug, related_ach, ua);
            }

            meta_html += `
                <tr>
                    <td>${meta_data.name}<br /><small>${meta_data.description}</small></td>
                    <td><img src="${lahee_check_and_fix_resource_url(game?.ImageIconURL)}" height="64" /></td>
                    <td>${lahee_render_achievement(game, ug, ach, ua)}</td>
                    <td>${ach?.Title ?? ("Unknown Achievement: " + ua.AchievementID)}<br /><small>${game?.Title ?? "Unknown Game"}</small></td>
                    <td>${related_html}</td>
                    <td>${ua.getLaterAchieveDate().toLocaleString()}</td>
                    <td>${ua.getLaterPlaytime().toStringWithoutMs()}</td>
                </tr>
            `;
        }
    }

    document.getElementById("meta_table").innerHTML = meta_html;
}

/**
 * @param user {LaheeUserData}
 * @returns {LaheeMetaResult|null}
 */
function lahee_check_meta_first(user) {
    var all_user_achievements_sorted = user.getAllUnlockedAchievements().sort(function (a, b) {
        return a.getAchieveDate() - b.getAchieveDate();
    });

    if (all_user_achievements_sorted[0]) {
        return new LaheeMetaResult(all_user_achievements_sorted[0], "The First", "The very first achievement you have obtained.");
    }

    return null;
}

function lahee_check_meta_nut(user) {
    var all_user_achievements = user.getAllAchievements();

    if (all_user_achievements.length < 2) { // condition can't be met if we have less than 2 achievements
        return null;
    }

    var highest_diff = 0; // currently highest time difference between two achievements
    /**
     * achievement before our current top time difference candidate
     * @type {?LaheeUserAchievementData}
     */
    var highest_diff_previous_ua = null; //
    /**
     * current highest time difference achievement
     * @type {?LaheeUserAchievementData}
     */
    var highest_diff_ua = null;

    for (const is_hardcore of [false, true]) {

        var previous_ua = null;
        /** @type {Array.<LaheeUserAchievementData>} */
        var all_user_achievements_sorted = all_user_achievements.slice().sort(function (a, b) {
            return is_hardcore ? a.AchieveDate - b.AchieveDate : a.AchieveDateSoftcore - b.AchieveDateSoftcore;
        });

        for (var ua of all_user_achievements_sorted) {

            var playtime = (is_hardcore ? ua.AchievePlaytime : ua.AchievePlaytimeSoftcore).valueOf();
            if (playtime <= 0) {
                continue;
            }

            var previous_playtime = previous_ua ? (is_hardcore ? previous_ua.AchievePlaytime : previous_ua.AchievePlaytimeSoftcore).valueOf() : 0;

            var diff = Math.abs(playtime - previous_playtime);
            if (diff > highest_diff) {
                var game1 = ua.UserGame.getGameData();
                var game2 = previous_ua?.UserGame.getGameData();
                if (!game2 || game1.ID == game2.ID) {
                    console.log("new nut: " + ua.AchievementID + " from " + previous_ua?.AchievementID + ", diff=" + diff);
                    highest_diff = diff;
                    highest_diff_previous_ua = previous_ua;
                    highest_diff_ua = ua;
                }
            }

            previous_ua = ua;
        }
    }

    if (highest_diff_ua && highest_diff_previous_ua) {
        var ach = highest_diff_previous_ua.getAchievementData();
        return new LaheeMetaResult(highest_diff_ua, "The Nut", "The achievement with the longest time between the previous achievement and this one.<br>(You: " + TimeSpan.fromMilliseconds(highest_diff).toStringWithoutMs() + " since " + (ach.Title ?? "Unknown Achievement: " + highest_diff_previous_ua.AchievementID) + ")", [highest_diff_previous_ua]);
    }

    return null;
}

function lahee_check_meta_grind(user) {
    var all_user_achievements_sorted = user.getAllUnlockedAchievements().sort(function (a, b) {
        return a.getAchieveDate() - b.getAchieveDate();
    });

    var current_highest_points = 0;
    var current_highest_playtime = 0;
    var current_highest_ua = null;

    for (var ua of all_user_achievements_sorted) {
        var ach = ua.getAchievementData();
        var playtime = ua.getAchievePlaytime().valueOf();

        if ((ach && ach.Points >= current_highest_points) && (!current_highest_ua || playtime > current_highest_playtime)) {
            current_highest_points = ach.Points;
            current_highest_playtime = playtime;
            current_highest_ua = ua;
        }
    }

    if (current_highest_ua != null) {
        return new LaheeMetaResult(current_highest_ua, "The Grind", "The achievement with the highest point value obtained after the longest amount of play time.<br>(You: " + current_highest_points + " Points)");
    }

    return null;
}

function lahee_check_meta_combo(user) {
    var all_user_achievements = user.getAllAchievements();

    if (all_user_achievements.length < 2) { // condition can't be met if we have less than 2 achievements
        return null;
    }

    var highest_combo_count = 1; // combo needs to be longer than 1
    /**
     * achievements of current best combo
     * @type {Array.<LaheeUserAchievementData>}
     */
    var highest_combo_ua = [];
    var highest_combo_time = 0; // time length how long the achievement combo was held

    for (const is_hardcore of [false, true]) {

        /** @type {Array.<LaheeUserAchievementData>} */
        var all_user_achievements_sorted = all_user_achievements.sort(function (a, b) {
            return is_hardcore ? a.AchievePlaytime - b.AchievePlaytime : a.AchievePlaytimeSoftcore - b.AchievePlaytimeSoftcore;
        });

        var current_combo_count = 0;
        /** @type {Array.<LaheeUserAchievementData>}  */
        var current_combo_ua = [];
        var current_combo_diff_total = 0;
        var current_game_id = 0;
        /** @type {?LaheeUserAchievementData} */
        var previous_ua = null;

        for (var ua of all_user_achievements_sorted) {

            var playtime = (is_hardcore ? ua.AchievePlaytime : ua.AchievePlaytimeSoftcore).valueOf();
            if (playtime <= 0) {
                continue;
            }

            var game_id = lahee_data.getAchievementById(ua.AchievementID)?.getGameData()?.ID ?? 0;

            var previous_playtime = previous_ua ? (is_hardcore ? previous_ua.AchievePlaytime : previous_ua.AchievePlaytimeSoftcore).valueOf() : 0;

            var diff = Math.abs(playtime - previous_playtime);
            if (diff < 1000 * 60 * 10 && game_id == current_game_id) { // at most 10 minutes between achievements
                current_combo_count++;
                current_combo_diff_total += diff;
                current_combo_ua.push(ua);
            } else {

                if (current_combo_count > highest_combo_count) {
                    highest_combo_count = current_combo_count;
                    highest_combo_ua = current_combo_ua;
                    highest_combo_time = current_combo_diff_total;
                }

                current_combo_count = 1;
                current_combo_ua = [ua];
                current_combo_diff_total = 0;
                current_game_id = game_id;
            }

            previous_ua = ua;
        }
    }

    if (highest_combo_count > 1) {

        console.log("combo timestamps: ", highest_combo_ua.map(ua => ua.getAchieveDate()));

        return new LaheeMetaResult(highest_combo_ua[0], "The Combo", "The longest combo of achievements within 10 minutes of each other.<br>(You: " + highest_combo_count + " within " + TimeSpan.fromMilliseconds(highest_combo_time).toStringWithoutMs() + ")", highest_combo_ua);
    }

    return null;
}

/**
 * @param [game] {?LaheeGameData}
 * @param [ug] {?LaheeUserGameData}
 * @param [a] {?LaheeAchievementData}
 * @param [ua] {?LaheeUserAchievementData}
 * @param [size] {?number}
 * @returns {string}
 */
function lahee_render_achievement(game, ug, a, ua, size) {

    var aid = ua?.AchievementID ?? a.ID ?? 0;
    var gid = game?.ID ?? 0;

    var status = ua?.Status ?? LaheeUserAchievementStatus.Locked;
    var protect = lahee_should_spoiler_protect(a, game);
    var title = a?.Title.replaceAll("\"", "&quot;") ?? "Unknown Achievement";
    var desc = a?.Description.replaceAll("\"", "&quot;") ?? "Unknown Achievement ID " + aid;
    var badge_url = lahee_check_and_fix_resource_url((status != LaheeUserAchievementStatus.Locked ? a?.BadgeURL : a?.BadgeLockedURL) ?? "/Badge/00000.png");
    var points = a?.Points ?? 0;

    if (status == LaheeUserAchievementStatus.Locked) {
        if ((protect & LaheeAchievementHideFlags.Name) != 0) {
            title = "Hidden";
        }
        if ((protect & LaheeAchievementHideFlags.Description) != 0) {
            desc = "Spoiler protection is enabled";
        }
        if ((protect & LaheeAchievementHideFlags.Icon) != 0) {
            badge_url = "/Badge/00000.png";
        }
        if ((protect & LaheeAchievementHideFlags.Points) != 0) {
            points = "???";
        }
    }

    var overlay = "";
    if (lahee_should_get_extended_data() && status == LaheeUserAchievementStatus.Locked && (protect & LaheeAchievementHideFlags.Flags) == 0 && !size) {
        overlay = lahee_render_achievement_ex(lahee_get_extended_achievement_data(aid));
    }

    return `<div class="ach_icon_container">
            <img src="${badge_url}"
                class="ach ach_type_${a?.Type} ach_status_${status} ach_flags_${a?.Flags} ${ug?.FlaggedAchievements?.includes(aid) ? "ach_flag_important" : ""}"
                onclick="lahee_select_ach(${gid}, ${aid});" 
                loading="lazy" 
                data-bs-html="true" 
                data-bs-toggle="tooltip" 
                data-bs-title="<b>${title}</b> (${points})<hr />${desc}" ${size ? "width='" + size + "'" : "width='64' height='64'"} 
            />
            ${overlay}
            </div>`;
}

function lahee_render_achievement_ex(aex) {
    var overlay = "";
    if (aex?.IsTrigger || aex?.MeasuredMax) {
        var first = false;
        overlay += `<div class="ach_ex_overlay">`;

        if (aex.IsTrigger) {
            if (first) {
                overlay += "<br />";
            }
            overlay += `<span class="ach_ex_trigger">[!]</span>`;
            if (!first) {
                first = true;
            }
        }

        if (aex.MeasuredMax) {
            if (first) {
                overlay += "<br />";
            }
            overlay += `<span class="ach_ex_measured">/${aex.MeasuredMax}</span>`;
            if (!first) {
                first = true;
            }
        }

        overlay += `</div>`;
    }
    return overlay;
}

function lahee_show_code_popup(edit_mode) {
    var ach = lahee_current_achievement;
    var game = ach.getGameData();
    if (!ach || !game) {
        return;
    }

    var ug = lahee_current_user.getUserGameData(game);
    var ua = ug.getAchievementData(ach);

    if (!ach.MemAddr) {
        alert("This achievement has no code.");
        return;
    }

    document.getElementById("download_ach_code_btn").disabled = true;
    lahee_request("r=laheeachievementcode&gameid=" + game.ID + "&aid=" + lahee_current_achievement.ID).then(function (ret) {
        var result = new LaheeAchievementCodeResponse(ret);
        document.getElementById("download_ach_code_btn").disabled = false;
        if (result.Success) {
            game.CodeNotes = result.CodeNotes;
            if (edit_mode) {
                if (localStorage.getItem("lahee_setting_first_time_edit") !== "true") {
                    bootstrap.Toast.getOrCreateInstance(document.getElementById("toast_first_edit")).show();
                    localStorage.setItem("lahee_setting_first_time_edit", "true");
                }
                lahee_update_edit_code_popup(game, ug, ach, ua, result.CodeNotes, result.TriggerGroups);
                if (!document.getElementById("codeEditModal").classList.contains("show")) {
                    lahee_popup = new bootstrap.Modal(document.getElementById('codeEditModal'), {});
                }
            } else {
                lahee_update_code_popup(game, ug, ach, ua, result.CodeNotes, result.TriggerGroups);
                lahee_popup = new bootstrap.Modal(document.getElementById('codeModal'), {});
            }
            lahee_popup.show();
        } else {
            alert("Error occurred while loading data: " + result.Error);
        }
    }).catch(function (e) {
        document.getElementById("download_ach_code_btn").disabled = false;
        console.log(e);
        alert("Error occurred while loading data: " + e);
    });
}

/**
 * @param game {LaheeGameData}
 * @param ug {LaheeUserGameData}
 * @param a {LaheeAchievementData}
 * @param ua {LaheeUserAchievementData}
 * @param code_notes {Array.<LaheeCodeNote>}
 * @param groups {any}
 */
function lahee_update_code_popup(game, ug, a, ua, code_notes, groups) {
    var html = "";

    for (var i = 0; i < groups.length; i++) {
        var group = groups[i];
        var ht = i == 0 ? "All the conditions in the core group must be true" : "When using Alt groups, for the achievement to trigger, all the conditions in the Core group MUST be true.&#013;And then all the conditions of ANY Alt group must be true.&#013;In other words, each Alt group uses OR logic.";
        html += "<tr><td colspan='7' class='text-center fw-bold'><span class='hoverable_text' title='" + ht + "'>Group " + (i + 1) + " (" + (i == 0 ? "Core" : "Alt " + i) + ")</span></td></tr>";

        for (var req of group.Requirements) {

            html += `<tr>
                <td><span class="hoverable_text" title="${RAToolsRequirement.getTriggerTypeDescription(req.Type)}">${RAToolsRequirement.getTriggerTypeName(req.Type)}</span></td>
                <td>
                    <span class="hoverable_text" title="${RAToolsField.getFieldTypeDescription(req.Left.Type)}">${RAToolsField.getFieldTypeName(req.Left.Type)}</span>
                    <span class="hoverable_text" title="${RAToolsField.getSizeDescription(req.Left.Size)}">${RAToolsField.getSizeName(req.Left.Size)}</span>
                </td>
                <td>${lahee_trigger_render_value(code_notes, req.Left)}</td>
                <td>${RAToolsRequirement.getOperatorText(req.Operator)}</td>
                <td>
                    <span class="hoverable_text" title="${RAToolsField.getFieldTypeDescription(req.Right.Type)}">${RAToolsField.getFieldTypeName(req.Right.Type)}</span>
                    <span class="hoverable_text" title="${RAToolsField.getSizeDescription(req.Right.Size)}">${RAToolsField.getSizeName(req.Right.Size)}</span>
                </td>
                <td>${lahee_trigger_render_value(code_notes, req.Right)}</td>
                <td>${req.HitCount}</td>
            </tr>`;
        }

    }

    document.getElementById("codeModalTitle").innerHTML = lahee_render_achievement(game, ug, a, ua, 32) + " " + a.Title + ": Achievement Code";
    document.getElementById("ach_code_desc").innerHTML = a.Description;
    document.getElementById("ach_code_table").innerHTML = html;
}

function lahee_find_code_note_text(code_notes, addr) {
    if (!code_notes) {
        return null;
    }
    for (var cn of code_notes) {
        if (Number(cn.Address) == addr) {
            return cn.Note;
        }
    }
    return null;
}

function lahee_trigger_render_value(code_notes, field) {
    var cn = null;
    if (field.IsMemoryReference) {
        cn = lahee_find_code_note_text(code_notes, field.Value);
    }

    var val;
    var addr;
    if (field.IsMemoryReference) {
        addr = "0x" + field.Value.toString(16);
        val = "<i>" + addr + "</i>";
    } else {
        val = field.Float != 0 ? field.Float : field.Value;
        addr = field.Float == 0 ? "0x" + val.toString(16) : null;
    }

    return lahee_trigger_render_value_html(cn, val, addr, field.IsMemoryReference);
}

function lahee_trigger_render_value_html(cn, val, addr, is_ref) {
    if (cn) { // If we have code notes, cut down the text a bit for inline display
        var was_cut = false;
        var string_cutoff = cn.indexOf("\n"); // only show first line if multiline
        if (string_cutoff > 0) {
            val = cn.substring(0, string_cutoff);
            was_cut = true;
        } else {
            val = cn;
        }
        string_cutoff = val.indexOf(". "); // only show first sentence if they are not seperated by newlines
        if (string_cutoff > 0) {
            val = val.substring(0, string_cutoff);
            was_cut = true;
        }
        var tcn = addr + ": " + cn.replaceAll("\'", "&#39;").replaceAll("\n", "&#013;");
        var ecn = cn.replaceAll("\'", "&#39;").replaceAll("\n", "<br />");
        if (was_cut) {
            return "<a class='hoverable_text' title='" + tcn + "' onclick='lahee_show_extended_cn(`" + addr + "`, `" + ecn + "`)'>" + val + "</a>";
        } else {
            return "<span class='hoverable_text' title='" + tcn + "'>" + val + "</span>";
        }
    } else if (addr && !is_ref) {
        return "<span class='hoverable_text' title='" + addr + "'>" + val + "</span>";
    } else {
        return val;
    }
}

function lahee_show_extended_cn(addr, text) {
    document.getElementById("extendedCodeNoteTitle").innerHTML = addr;
    document.getElementById("extendedCodeNoteModalText").innerHTML = text;
    lahee_popup_2 = new bootstrap.Modal(document.getElementById('extendedCodeNoteModal'), {});
    lahee_popup_2.show();
}

function lahee_build_game_selector(check_userdata) {
    var current_user_id = document.getElementById("user_select").value;
    var user = lahee_data.getUserById(current_user_id);

    var current_game_id = document.getElementById("game_select").value;

    var now = new Date();
    var game_list = lahee_data.games.slice();

    var select_html = "";

    if (user && check_userdata) {

        select_html += "<optgroup label='Recently Played'>";
        for (var game of game_list) {
            var ug = user.getUserGameData(game);
            if (now - ug.LastPlay < 30 * 24 * 60 * 60 * 1000) {
                select_html += "<option value='" + game.ID + "' " + (lahee_current_game?.ID == game.ID ? "selected" : "") + ">" + game.Title + "</option>";
                game_list = game_list.filter(g => g.ID != game.ID);
            }
        }
        select_html += "</optgroup>";

        select_html += "<optgroup label='Unplayed'>";
        for (var game of game_list) {
            var ug = user.getUserGameData(game);
            if (!ug.Achievements || Object.keys(ug.Achievements).length == 0) {
                select_html += "<option value='" + game.ID + "' " + (lahee_current_game?.ID == game.ID ? "selected" : "") + ">" + game.Title + "</option>";
                game_list = game_list.filter(g => g.ID != game.ID);
            }
        }
        select_html += "</optgroup>";

        // calculate beaten/completed games first, so unfinished doesn't take priority
        var games_completed = "<optgroup label='Completed'>";
        for (var game of game_list) {
            var ug = user.getUserGameData(game);
            var ach_arr = game.getAllAchievements();
            if (ug.Achievements && Object.keys(ug.Achievements).length >= ach_arr.length) {
                games_completed += "<option value='" + game.ID + "' " + (lahee_current_game?.ID == game.ID ? "selected" : "") + ">" + game.Title + "</option>";
                game_list = game_list.filter(g => g.ID != game.ID);
            }
        }
        games_completed += "</optgroup>";

        var games_beaten = "<optgroup label='Beaten'>";
        for (var game of game_list) {
            var ach_arr = game.getAllAchievements();
            var completion_ids = ach_arr.filter(a => a.Type == LaheeAchievementType.win_condition).map(a => a.ID) ?? [];
            var ug = user.getUserGameData(game);
            if (Object.values(ug.Achievements).filter(a => completion_ids.includes(a.AchievementID) && a.Status > 0).length > 0) {
                games_beaten += "<option value='" + game.ID + "' " + (lahee_current_game?.ID == game.ID ? "selected" : "") + ">" + game.Title + "</option>";
                game_list = game_list.filter(g => g.ID != game.ID);
            }
        }
        games_beaten += "</optgroup>";

        select_html += "<optgroup label='Unfinished'>";
        for (var game of game_list) {
            var ug = user.getUserGameData(game);
            var ach_arr = game.getAllAchievements();
            if (!ug.Achievements || Object.keys(ug.Achievements).length < ach_arr.length) {
                select_html += "<option value='" + game.ID + "' " + (lahee_current_game?.ID == game.ID ? "selected" : "") + ">" + game.Title + "</option>";
                game_list = game_list.filter(g => g.ID != game.ID);
            }
        }
        select_html += "</optgroup>";

        select_html += games_beaten;
        select_html += games_completed;

    } else {

        if (check_userdata) {
            console.warn("cannot create game selector based on userdata because no userdata is available");
        }

        for (var game of lahee_data.games) {
            select_html += "<option value='" + game.ID + "'>" + game.Title + "</option>";
        }

    }

    document.getElementById("game_select").innerHTML = select_html;
    document.getElementById("game_select").value = current_game_id;
}

function lahee_settings_load() {
    document.getElementById("lahee_setting_ach_grouping").checked = localStorage.getItem("lahee_setting_ach_grouping") === "true";
    document.getElementById("lahee_setting_ach_no_margin").checked = localStorage.getItem("lahee_setting_ach_no_margin") === "true";
    document.getElementById("lahee_setting_spoiler_protect_type").value = localStorage.getItem("lahee_setting_spoiler_protect_type") ?? (LaheeAchievementHideFlags.Name | LaheeAchievementHideFlags.Description);
    document.getElementById("lahee_setting_spoiler_protect_ach_type").value = localStorage.getItem("lahee_setting_spoiler_protect_ach_type") ?? LaheeSpoilerHideType.Progression;
    document.getElementById("lahee_setting_spoiler_protect_ach_type_post_clear").value = localStorage.getItem("lahee_setting_spoiler_protect_ach_type_post_clear") ?? LaheeSpoilerHideType.Progression;
    document.getElementById("lahee_setting_split_sizes").value = localStorage.getItem("lahee_setting_split_sizes");
    document.getElementById("lahee_setting_show_metaflags").checked = localStorage.getItem("lahee_setting_show_metaflags") === "true";
    lahee_settings_update_selections();
}

function lahee_settings_save() {
    var reload = false;

    if ((localStorage.getItem("lahee_setting_show_metaflags") === "true") != document.getElementById("lahee_setting_show_metaflags").checked) {
        reload = true;
        lahee_set_page("page_loading");
        lahee_set_loading(0);
    }

    localStorage.setItem("lahee_setting_ach_grouping", document.getElementById("lahee_setting_ach_grouping").checked);
    localStorage.setItem("lahee_setting_ach_no_margin", document.getElementById("lahee_setting_ach_no_margin").checked);
    localStorage.setItem("lahee_setting_spoiler_protect_type", document.getElementById("lahee_setting_spoiler_protect_type").value);
    localStorage.setItem("lahee_setting_spoiler_protect_ach_type", document.getElementById("lahee_setting_spoiler_protect_ach_type").value);
    localStorage.setItem("lahee_setting_spoiler_protect_ach_type_post_clear", document.getElementById("lahee_setting_spoiler_protect_ach_type_post_clear").value);
    localStorage.setItem("lahee_setting_show_metaflags", document.getElementById("lahee_setting_show_metaflags").checked);

    bootstrap.Toast.getOrCreateInstance(document.getElementById("toast_saved")).show();

    if (reload) {
        window.location.reload();
    }
    return !reload;
}

function lahee_settings_reset() {
    localStorage.clear();
    window.location.reload();
}

function lahee_settings_apply() {
    var no_margin_enabled = localStorage.getItem("lahee_setting_ach_no_margin");
    var grid = document.getElementById("achievement_grid");
    if (no_margin_enabled === "true") {
        grid.style.margin = "0";
        grid.style.padding = "0";
    } else {
        grid.style.removeProperty("margin");
        grid.style.removeProperty("padding");
    }

    if (lahee_data) {
        lahee_change_game();
    }
}

function lahee_notify(n) {
    if (Notification.permission == "granted") {
        new Notification("LAHEE Notification", {body: n.notification});
    }
}

function lahee_should_get_extended_data() {
    return localStorage.getItem("lahee_setting_show_metaflags") === "true";
}

function lahee_get_extended_achievement_data(id) {
    if (!lahee_data.achievements_extended) {
        return null;
    }
    return lahee_data.achievements_extended[id];
}

function lahee_set_extended_display() {
    var show = lahee_should_get_extended_data();
    document.getElementById("adetail_ex_trigger_row").style.display = show ? "" : "none";
    document.getElementById("adetail_ex_measured_row").style.display = show ? "" : "none";
}

function lahee_check_and_fix_resource_url(url) {
    if (!url) {
        return url;
    }
    var target = !url.includes(":") ? window.location.host : window.location.hostname;
    return url
        .replace("localhost", target)
        .replace("media.retroachievements.org", target)
        .replace("retroachievements.org", target);
}

function lahee_show_notes_popup() {
    var ach = lahee_current_achievement;
    var game = ach.getGameData();
    if (!ach || !game) {
        return;
    }

    var ug = lahee_current_user.getUserGameData(game);
    var ua = ug.getAchievementData(ach);

    if (!ach.MemAddr) {
        alert("This achievement has no code.");
        return;
    }

    document.getElementById("commentModalTitle").innerHTML = lahee_render_achievement(game, ug, ach, ua, 32) + " " + ach.Title + ": Notes";

    document.getElementById("comment_content").innerHTML = lahee_generate_comment_html(ach.ID);

    lahee_popup = new bootstrap.Modal(document.getElementById('commentModal'), {});
    lahee_popup.show();
}

/**
 * @param [ach] {?LaheeAchievementData}
 * @param [game] {?LaheeGameData}
 * @returns {LaheeAchievementHideFlags}
 */
function lahee_should_spoiler_protect(ach, game) {
    if (!ach || !game) {
        return LaheeAchievementHideFlags.None;
    }

    var isBeaten = lahee_current_user.hasBeaten(game);

    /** @type {LaheeAchievementHideFlags} */
    var userType = localStorage.getItem("lahee_setting_spoiler_protect_type") ?? (LaheeAchievementHideFlags.Name | LaheeAchievementHideFlags.Description);
    /** @type {LaheeSpoilerHideType} */
    var userAType = (isBeaten ? localStorage.getItem("lahee_setting_spoiler_protect_ach_type_post_clear") : localStorage.getItem("lahee_setting_spoiler_protect_ach_type")) ?? LaheeSpoilerHideType.Progression;

    var hide = false;
    if (userAType == LaheeSpoilerHideType.WinCondition) {
        hide = ach.Type == LaheeAchievementType.win_condition;
    } else if (userAType == LaheeSpoilerHideType.Progression) {
        hide = ach.Type == LaheeAchievementType.win_condition || ach.Type == LaheeAchievementType.progression;
    } else if (userAType == LaheeSpoilerHideType.AllButMissables) {
        hide = ach.Type != LaheeAchievementType.missable;
    } else if (userAType == LaheeSpoilerHideType.All) {
        hide = true;
    } else if (userAType == LaheeSpoilerHideType.AllUntilWinCondition) {
        var wach = game.getWinCondition();
        if (wach) {
            var all = game.getAllAchievements();
            hide = all.indexOf(ach) <= all.indexOf(wach);
        }
    } else if (userAType == LaheeSpoilerHideType.AllUntilWinConditionExceptMissable) {
        var wach = game.getWinCondition();
        if (wach) {
            var all = game.getAllAchievements();
            hide = all.indexOf(ach) <= all.indexOf(wach);
        }
        hide = hide && ach.Type != LaheeAchievementType.missable;
    }

    return hide ? userType : LaheeAchievementHideFlags.None;
}

function lahee_settings_update_selections() {
    document.getElementById("lahee_setting_spoiler_protect_ach_type").disabled = document.getElementById("lahee_setting_spoiler_protect_type").value == 0;
    document.getElementById("lahee_setting_spoiler_protect_ach_type_post_clear").disabled = document.getElementById("lahee_setting_spoiler_protect_type").value == 0;
}

function lahee_check_open_danger_menu(event) {
    if (event.keyCode == 120 && lahee_current_user && lahee_current_game) {
        document.getElementById("lahee_danger_zone_current_user").innerText = "Currently selected user:\n" + lahee_current_user.toString();
        document.getElementById("lahee_danger_zone_current_game").innerText = "Currently selected game:\n" + lahee_current_game.toString();
        document.getElementById("lahee_danger_zone_current_achievement_r").innerHTML = (lahee_current_achievement ? lahee_render_achievement(lahee_current_game, null, lahee_current_achievement, null, 32) + " " + lahee_current_achievement.Title : "none");
        document.getElementById("lahee_danger_zone_lock_achievement").disabled = !lahee_current_achievement;
        document.getElementById("lahee_danger_zone_unlock_achievement").disabled = !lahee_current_achievement;
        lahee_popup = new bootstrap.Modal(document.getElementById('dangerModal'), {});
        lahee_popup.show();
    }
}

function lahee_danger_lock() {
    lahee_request("r=laheeadmin&mode=lock&user=" + lahee_current_user.UserName + "&gameid=" + lahee_current_game.ID + "&aid=" + lahee_current_achievement.ID).then(function (ret) {
        var result = new RAResponseBase(ret);
        if (result.Success) {
            lahee_popup.hide();
        } else {
            alert("Error occurred: " + result.Error);
        }
    }).catch(function (e) {
        console.error(e);
        alert("Error occurred: " + e);
    });
}

function lahee_danger_unlock(hardcore) {
    lahee_request("r=laheeadmin&mode=unlock&hardcore=" + hardcore + "&user=" + lahee_current_user.UserName + "&gameid=" + lahee_current_game.ID + "&aid=" + lahee_current_achievement.ID).then(function (ret) {
        var result = new RAResponseBase(ret);
        if (result.Success) {
            lahee_popup.hide();
        } else {
            alert("Error occurred: " + result.Error);
        }
    }).catch(function (e) {
        console.error(e);
        alert("Error occurred: " + e);
    });
}

function lahee_danger_lock_all() {
    if (confirm("Are you sure that you want to RESET ALL ACHIEVEMENTS for " + lahee_current_user + " in " + lahee_current_game + "?")) {
        lahee_request("r=laheeadmin&mode=lock_all&user=" + lahee_current_user.UserName + "&gameid=" + lahee_current_game.ID + "&aid=0").then(function (ret) {
            var result = new RAResponseBase(ret);
            if (result.Success) {
                lahee_popup.hide();
            } else {
                alert("Error occurred: " + result.Error);
            }
        }).catch(function (e) {
            console.error(e);
            alert("Error occurred: " + e);
        });
    }
}

function lahee_danger_delete_all() {
    if (confirm("Are you sure that you want to DELETE ALL USER DATA for " + lahee_current_user + " in " + lahee_current_game + "?")) {
        lahee_request("r=laheeadmin&mode=delete_all&user=" + lahee_current_user.UserName + "&gameid=" + lahee_current_game.ID + "&aid=0").then(function (ret) {
            var result = new RAResponseBase(ret);
            if (result.Success) {
                window.location.reload();
            } else {
                alert("Error occurred: " + result.Error);
            }
        }).catch(function (e) {
            console.error(e);
            alert("Error occurred: " + e);
        });
    }
}

function lahee_danger_export_all() {
    var game = lahee_current_game;
    if (!game) {
        return;
    }

    window.open(LAHEE_URL + "?r=laheeachievementcodedump&gameid=" + game.ID, "_blank");
}

function lahee_jump_to_game(gid) {
    document.getElementById('game_select').value = gid;
    lahee_change_game();
    lahee_set_page('page_achievements');
}

/**
 * @param game {LaheeGameData}
 * @param ug {LaheeUserGameData}
 * @param a {LaheeAchievementData}
 * @param ua {LaheeUserAchievementData}
 * @param code_notes {Array.<LaheeCodeNote>}
 * @param groups {any}
 */
function lahee_update_edit_code_popup(game, ug, a, ua, code_notes, groups) {
    lahee_edit_code_note_list = code_notes;
    var html = "";

    for (var g = 0; g < groups.length; g++) {
        var group = groups[g];
        var ht = g == 0 ? "All the conditions in the core group must be true" : "When using Alt groups, for the achievement to trigger, all the conditions in the Core group MUST be true.&#013;And then all the conditions of ANY Alt group must be true.&#013;In other words, each Alt group uses OR logic.";
        html += "<tr><td colspan='8' class='text-center fw-bold'><span class='hoverable_text' title='" + ht + "'>Group " + (g + 1) + " (" + (g == 0 ? "Core" : "Alt " + g) + ")</span></td></tr>";

        for (var r = 0; r < group.Requirements.length; r++) {
            var req = group.Requirements[r];

            html += `<tr>
                <td><select id="edit_${g}_${r}_trigger" onchange="this.setAttribute('title', RAToolsRequirement.getTriggerTypeDescription(Number(this.value)))">${RAToolsRequirement.buildTriggerTypeSelectContent(req.Type)}</select></td>
                <td>
                    <select id="edit_${g}_${r}_l_type" onchange="this.setAttribute('title', RAToolsField.getFieldTypeDescription(Number(this.value)))">${RAToolsField.buildFieldTypeSelectContent(req.Left.Type)}</select>
                    <select id="edit_${g}_${r}_l_size" onchange="this.setAttribute('title', RAToolsField.getSizeDescription(Number(this.value)))">${RAToolsField.buildSizeSelectContent(req.Left.Size)}</select>
                </td>
                <td>
                    <input id="edit_${g}_${r}_l_value" onchange="lahee_update_edit_code_value_info(this.id, Number(this.value));" type="number" value="${req.Left.IsFloat ? req.Left.Float : req.Left.Value}" min="0" /><br />
                    <small id="edit_${g}_${r}_l_value_info"></small>
                </td>
                <td><select id="edit_${g}_${r}_operator" onchange="this.setAttribute('title', RAToolsRequirement.getOperatorText(Number(this.value)))">${RAToolsRequirement.buildOperatorSelectContent(req.Operator)}</select></td>
                <td>
                    <select id="edit_${g}_${r}_r_type" onchange="this.setAttribute('title', RAToolsField.getFieldTypeDescription(Number(this.value)))">${RAToolsField.buildFieldTypeSelectContent(req.Right.Type)}</select>
                    <select id="edit_${g}_${r}_r_size" onchange="this.setAttribute('title', RAToolsField.getSizeDescription(Number(this.value)))">${RAToolsField.buildSizeSelectContent(req.Right.Size)}</select>
                </td>
                <td>
                    <input id="edit_${g}_${r}_r_value" onchange="lahee_update_edit_code_value_info(this.id, Number(this.value));" type="number" value="${req.Left.IsFloat ? req.Right.Float : req.Right.Value}" min="0" /><br />
                    <small id="edit_${g}_${r}_r_value_info"></small>
                </td>
                <td><input id="edit_${g}_${r}_hitcount" class="hitcount" type="number" value="${req.HitCount}" /></td>
                <td>
                    <div class="famfamfam-silk accept clickable_icon" onclick="lahee_edit_update_entry(${g}, ${r});"></div>
                    <div class="famfamfam-silk delete clickable_icon" onclick="lahee_edit_delete_entry(${g}, ${r});"></div>
                </td>
            </tr>`;
        }

        html += `<tr class="new">
            <td><select id="edit_${g}_-1_trigger" onchange="this.setAttribute('title', RAToolsRequirement.getTriggerTypeDescription(Number(this.value)))">${RAToolsRequirement.buildTriggerTypeSelectContent()}</select></td>
            <td>
                <select id="edit_${g}_-1_l_type" onchange="this.setAttribute('title', RAToolsField.getFieldTypeDescription(Number(this.value)))">${RAToolsField.buildFieldTypeSelectContent()}</select>
                <select id="edit_${g}_-1_l_size" onchange="this.setAttribute('title', RAToolsField.getSizeDescription(Number(this.value)))">${RAToolsField.buildSizeSelectContent()}</select>
            </td>
            <td>
                <input id="edit_${g}_-1_l_value" onchange="lahee_update_edit_code_value_info(this.id, Number(this.value));" type="number" value="0" min="0" /><br />
                <small id="edit_${g}_-1_l_value_info"></small>
            </td>
            <td><select id="edit_${g}_-1_operator" onchange="this.setAttribute('title', RAToolsRequirement.getOperatorText(Number(this.value)))">${RAToolsRequirement.buildOperatorSelectContent()}</select></td>
            <td>
                <select id="edit_${g}_-1_r_type" onchange="this.setAttribute('title', RAToolsField.getFieldTypeDescription(Number(this.value)))">${RAToolsField.buildFieldTypeSelectContent()}</select>
                <select id="edit_${g}_-1_r_size" onchange="this.setAttribute('title', RAToolsField.getSizeDescription(Number(this.value)))">${RAToolsField.buildSizeSelectContent()}</select>
            </td>
            <td>
                <input id="edit_${g}_-1_r_value" onchange="lahee_update_edit_code_value_info(this.id, Number(this.value));" type="number" value="0" min="0" /><br />
                <small id="edit_${g}_-1_r_value_info"></small>
            </td>
            <td><input id="edit_${g}_-1_hitcount" class="hitcount" type="number" value="0" /></td>
            <td>
                <div class="famfamfam-silk accept clickable_icon" onclick="lahee_edit_new_entry(${g});"></div>
            </td>
        </tr>`;

    }

    document.getElementById("codeModalEditTitle").innerHTML = lahee_render_achievement(game, ug, a, ua, 32) + " " + a.Title + ": Edit Achievement";
    document.getElementById("ach_code_edit_name").value = a.Title;
    document.getElementById("ach_code_edit_desc").value = a.Description;
    document.getElementById("ach_code_edit_points").value = a.Points;
    document.getElementById("ach_code_edit_table").innerHTML = html;

    for (var select of document.querySelectorAll("#ach_code_edit_table select")) {
        select.dispatchEvent(new Event("change"));
    }
    for (var input of document.querySelectorAll("#ach_code_edit_table input")) {
        input.dispatchEvent(new Event("change"));
    }
}

function lahee_update_edit_code_value_info(id, value) {
    var game = lahee_current_game;
    if (!game) {
        return;
    }

    var cn = value > 0 ? lahee_find_code_note_text(game.CodeNotes, value) : null;

    document.getElementById(id + "_info").innerHTML = lahee_trigger_render_value_html(cn, value, value, false) + " (0x" + Number(value).toString(16) + ")";
}

function lahee_edit_new_entry(g) {
    lahee_edit_update_entry(g, -1);
}

function lahee_edit_update_entry(g, r) {
    var trigger = document.getElementById("edit_" + g + "_" + r + "_trigger").value;
    var ltype = document.getElementById("edit_" + g + "_" + r + "_l_type").value;
    var lsize = document.getElementById("edit_" + g + "_" + r + "_l_size").value;
    var lvalue = document.getElementById("edit_" + g + "_" + r + "_l_value").value;
    var operator = document.getElementById("edit_" + g + "_" + r + "_operator").value;
    var rtype = document.getElementById("edit_" + g + "_" + r + "_r_type").value;
    var rsize = document.getElementById("edit_" + g + "_" + r + "_r_size").value;
    var rvalue = document.getElementById("edit_" + g + "_" + r + "_r_value").value;
    var hitcount = document.getElementById("edit_" + g + "_" + r + "_hitcount").value;

    lahee_request("r=laheeeditupdate&gameid=" + lahee_current_game.ID + "&aid=" + lahee_current_achievement.ID + "&groupindex=" + g + "&requirementindex=" + r + "&trigger=" + trigger + "&ltype=" + ltype + "&lsize=" + lsize + "&lvalue=" + lvalue + "&operator=" + operator + "&rtype=" + rtype + "&rsize=" + rsize + "&rvalue=" + rvalue + "&hitcount=" + hitcount).then(function (ret) {
        var result = new RAResponseBase(ret);
        if (result.Success) {
            bootstrap.Toast.getOrCreateInstance(document.getElementById("toast_edit_ok")).show();
            lahee_show_code_popup(true);
        } else {
            alert("Error occurred while updating requirement: " + result.Error);
        }
    }).catch(function (e) {
        console.error(e);
        alert("Error occurred while updating requirement: " + e);
    });
}

function lahee_edit_delete_entry(g, r) {
    if (confirm("Are you sure that you want to delete a condition?")) {
        lahee_request("r=laheeeditdelete&gameid=" + lahee_current_game.ID + "&aid=" + lahee_current_achievement.ID + "&groupindex=" + g + "&requirementindex=" + r).then(function (ret) {
            var result = new RAResponseBase(ret);
            if (result.Success) {
                bootstrap.Toast.getOrCreateInstance(document.getElementById("toast_edit_ok")).show();
                lahee_show_code_popup(true);
            } else {
                alert("Error occurred while deleting requirement: " + result.Error);
            }
        }).catch(function (e) {
            console.error(e);
            alert("Error occurred while deleting requirement: " + e);
        });
    }
}

function lahee_edit_update_info() {
    var name = encodeURIComponent(document.getElementById("ach_code_edit_name").value);
    var points = document.getElementById("ach_code_edit_points").value;
    var desc = encodeURIComponent(document.getElementById("ach_code_edit_desc").value);

    lahee_request("r=laheeeditinfo&gameid=" + lahee_current_game.ID + "&aid=" + lahee_current_achievement.ID + "&name=" + name + "&points=" + points + "&desc=" + desc).then(function (ret) {
        var result = new RAResponseBase(ret);
        if (result.Success) {
            bootstrap.Toast.getOrCreateInstance(document.getElementById("toast_edit_ok")).show();
        } else {
            alert("Error occurred while updating achievement: " + result.Error);
        }
    }).catch(function (e) {
        console.error(e);
        alert("Error occurred while updating achievement: " + e);
    });
}

function lahee_show_code_note_list() {

    var html = "";

    for (var cn of lahee_edit_code_note_list) {
        html += `<tr>
            <td>${cn.Address}</td>
            <td>${cn.Note.replaceAll("\n", "<br />")}</td>
        </tr>`;
    }

    document.getElementById("codeNoteListTitle").innerHTML = "Code Note List";
    document.getElementById("code_note_list_table").innerHTML = html;
    lahee_popup_2 = new bootstrap.Modal(document.getElementById('codeNoteListModal'), {});
    lahee_popup_2.show();
}