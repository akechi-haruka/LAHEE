using System.Collections.Concurrent;
using System.Drawing;
using System.Drawing.Imaging;
using System.Text;
using HttpMultipartParser;
using LAHEE.Data;
using LAHEE.Util;
using Microsoft.Extensions.Logging;
using RATools.Data;
using WatsonWebserver.Core;
using WatsonWebserver.Lite;
using AchievementType = LAHEE.Data.AchievementType;
using CodeNote = LAHEE.Data.CodeNote;
using HttpMethod = WatsonWebserver.Core.HttpMethod;

namespace LAHEE;

static class Network {
    public const string LOCAL_HOST = "localhost";
    public const string BASE_DIR = "/";
    public static string LocalUrl;

    internal const string RA_ROUTE_HEADER = "X-RA-Route";

    private static WebserverLite server;
    internal static Dictionary<string, Func<HttpContextBase, Task>> RARoutes;

    public static void Initialize() {
        Log.Network.LogDebug("Initializing network...");

        int localPort = Program.Config.GetInt("LAHEE", "WebPort");
        LocalUrl = "http://" + LOCAL_HOST + ":" + localPort + BASE_DIR;

        server = new WebserverLite(new WebserverSettings("0.0.0.0", localPort), Routes.DefaultNotFoundRoute);

        server.Events.Logger += WatsonLogger;
        server.Settings.Debug.Responses = Program.Config.GetBool("Watson", "DebugResponses");
        server.Settings.Debug.Requests = Program.Config.GetBool("Watson", "DebugRequests");
        server.Settings.Debug.Routing = Program.Config.GetBool("Watson", "DebugRouting");

        server.Routes.PreAuthentication.Static.Add(HttpMethod.GET, BASE_DIR, Routes.RedirectWeb, Routes.DefaultErrorRoute);
        server.Routes.PreAuthentication.Static.Add(HttpMethod.OPTIONS, BASE_DIR + "dorequest.php", Routes.DisableCors, Routes.DefaultErrorRoute);
        server.Routes.PreAuthentication.Static.Add(HttpMethod.GET, BASE_DIR + "dorequest.php", Routes.RARequestRoute, Routes.DefaultErrorRoute);
        server.Routes.PreAuthentication.Static.Add(HttpMethod.POST, BASE_DIR + "dorequest.php", Routes.RARequestRoute, Routes.DefaultErrorRoute);
        server.Routes.PreAuthentication.Static.Add(HttpMethod.POST, BASE_DIR + "doupload.php", Routes.RAUploadRoute, Routes.DefaultErrorRoute);

        server.Routes.PreAuthentication.Content = new CacheableContentRouteManager(Program.Config.GetInt("Watson", "ResourceCacheSeconds"));
        server.Routes.PreAuthentication.Content.Add(BASE_DIR + "Badge/", true);
        server.Routes.PreAuthentication.Content.Add(BASE_DIR + "UserPic/", true);
        server.Routes.PreAuthentication.Content.Add(BASE_DIR + "Web/", true);

        server.Routes.PostRouting = Routes.PostRouting;

        RARoutes = new Dictionary<string, Func<HttpContextBase, Task>>();
        AddRARoute("laheeinfo", Routes.LaheeInfo);
        AddRARoute("laheeuserinfo", Routes.LaheeUserInfo);
        AddRARoute("laheefetchcomments", Routes.LaheeFetchComments);
        AddRARoute("laheewritecomment", Routes.LaheeWriteComment);
        AddRARoute("laheedeletecomment", Routes.LaheeDeleteComment);
        AddRARoute("laheeflagimportant", Routes.LaheeFlagImportant);
        AddRARoute("laheetriggerfetch", Routes.LaheeTriggerFetch);
        AddRARoute("laheeachievementcode", Routes.LaheeGetAchievementCode);
        AddRARoute("login", Routes.RALogin);
        AddRARoute("login2", Routes.RALogin);
        AddRARoute("gameid", Routes.RAGameId);
        AddRARoute("patch", Routes.RAPatch);
        AddRARoute("startsession", Routes.RAStartSession);
        AddRARoute("awardachievement", Routes.RAAwardAchievement);
        AddRARoute("ping", Routes.RAPing);
        AddRARoute("submitlbentry", Routes.RASubmitLeaderboardEntry);
        AddRARoute("achievementsets", Routes.RAAchievementSets);
        AddRARoute("latestintegration", Routes.RALatestIntegration);
        AddRARoute("codenotes2", Routes.RACodeNotes2);
        AddRARoute("badgeiter", Routes.RABadgeIter);
        AddRARoute("uploadachievement", Routes.RAUploadAchievement);
        AddRARoute("richpresencepatch", Routes.RARichPresencePatch);
        AddRARoute("hashlibrary", Routes.RAHashLibrary);
        AddRARoute("allprogress", Routes.RAAllProgress);
        AddRARoute("gameinfolist", Routes.RAGameInfoList);
        AddRARoute("laheeadmin", Routes.LaheeAdminCommand);
        AddRARoute("laheeachievementcodedump", Routes.LaheeGetAchievementCodeDump);
        AddRARoute("laheeeditdelete", Routes.LaheeEditDelete);
        AddRARoute("laheeeditupdate", Routes.LaheeEditUpdate);
        AddRARoute("laheeeditinfo", Routes.LaheeEditInfo);

        Log.Network.LogInformation("Starting webserver on {H}:{P}", server.Settings.Hostname, server.Settings.Port);
        server.Start();
        Log.Network.LogDebug("Started.");
    }

    private static void WatsonLogger(string obj) {
        Log.Network.LogDebug(obj);
    }

    private static void AddRARoute(string key, Func<HttpContextBase, Task> route) {
        RARoutes.Add(key, route);
        Log.Network.LogDebug("Added route: " + key);
    }

    public static void Stop() {
        Log.Network.LogDebug("Stopping webserver");
        server.Stop();
    }

    public static void CorrectResourcePath(string resourceHost, ref string url) {
        if (url != null && !url.StartsWith("http")) {
            url = resourceHost + url;
        }
    }
}

static class Routes {
    internal static async Task DefaultNotFoundRoute(HttpContextBase ctx) {
        Log.Network.LogWarning("Not found: {u}", ctx.Request.Url.RawWithQuery);
        ctx.Response.StatusCode = 404;
        await ctx.Response.Send("kweh.");
    }

    internal static async Task DefaultErrorRoute(HttpContextBase ctx, Exception e) {
        ctx.Response.StatusCode = 500;
        Log.Network.LogError("Failed to handle request to " + ctx.Request.Url.RawWithQuery + " from " + ctx.Request.Source + ": " + e);
        Log.Network.LogInformation("Request content: " + ctx.Request.DataAsString);
        await ctx.Response.Send(e.Message);
    }

    internal static async Task RedirectWeb(HttpContextBase ctx) {
        ctx.Response.Headers.Add("Location", "Web/");
        ctx.Response.StatusCode = 308;
        await ctx.Response.Send();
    }

    internal static Task PostRouting(HttpContextBase ctx) {
        string raRoute = ctx.Response.Headers.Get(Network.RA_ROUTE_HEADER);
        if (raRoute != null) {
            Log.Network.LogInformation("{Method} {Url} ({RAPath}): {ResponseCode} {ResponseLength} {UserAgent}", ctx.Request.Method, ctx.Request.Url.RawWithQuery, raRoute, ctx.Response.StatusCode, ctx.Response.ContentLength, ctx.Request.Useragent);
        } else {
            Log.Network.LogDebug("{Method} {Url}: {ResponseCode} {ResponseLength} {UserAgent}", ctx.Request.Method, ctx.Request.Url.RawWithQuery, ctx.Response.StatusCode, ctx.Response.ContentLength, ctx.Request.Useragent);
        }

        return Task.CompletedTask;
    }

    internal static async Task DisableCors(HttpContextBase ctx) {
        ctx.Response.Headers.Add("Access-Control-Allow-Origin", "*");
        ctx.Response.StatusCode = 204;
        await ctx.Response.Send();
    }

    internal static async Task RARequestRoute(HttpContextBase ctx) {
        string r = ctx.Request.GetParameter("r");
        Log.Network.LogDebug("RA Request: {r}", r);
        ctx.Response.Headers.Add(Network.RA_ROUTE_HEADER, r);
        if (Network.RARoutes.ContainsKey(r)) {
            await Network.RARoutes[r].Invoke(ctx);
        } else {
            Log.Network.LogError("Request route not found: {r}", r);
            await DefaultNotFoundRoute(ctx);
        }
    }

    internal static async Task RAUploadRoute(HttpContextBase ctx) {
        string part = ctx.Request.ContentType.Split('=')[1];
        Log.Network.LogDebug("Upload request. form-data part = {f}", part);
        using (MemoryStream ms = new MemoryStream(ctx.Request.DataAsBytes)) {
            MultipartFormDataParser form = await MultipartFormDataParser.ParseAsync(ms);
            string r = form.GetParameterValue("r");
            if (r == null) {
                r = "uploadbadgeimage";
            }

            Log.Network.LogDebug("RA Upload Request: {r}", r);
            ctx.Response.Headers.Add(Network.RA_ROUTE_HEADER, r);
            if (r == "uploadbadgeimage") {
                if (OperatingSystem.IsWindowsVersionAtLeast(6, 1)) {
                    if (form.Files.Count > 0) {
                        string badgeDirectory = Program.Config.Get("LAHEE", "BadgeDirectory");
                        int badgeId = StaticDataManager.AssignNextCustomAchievementId();

                        Image img = Image.FromStream(form.Files[0].Data);
                        Bitmap resized = Utils.ResizeImage(img, 64, 64);
                        resized.Save(Path.Combine(badgeDirectory, badgeId + ".png"), ImageFormat.Png);

                        Bitmap locked = Utils.MakeGrayscale3(resized);
                        locked.Save(Path.Combine(badgeDirectory, badgeId + "_lock.png"), ImageFormat.Png);

                        Log.Data.LogInformation("Saved uploaded badge image to {id}.png", badgeId);
                        await ctx.Response.SendJson(new RAUploadFileResponse() {
                            Success = true,
                            Response = new RAUploadFileResponse.ResponseClass() {
                                BadgeIter = badgeId.ToString()
                            }
                        });
                    } else {
                        await ctx.Response.Send("No file provided.");
                    }
                } else {
                    await ctx.Response.Send("This is only supported on Windows.");
                }
            } else {
                Log.Network.LogError("Request route not found: {r}", r);
                await DefaultNotFoundRoute(ctx);
            }
        }
    }

    internal static async Task RALogin(HttpContextBase ctx) {
        string username = ctx.Request.GetParameter("u");
        //string password = ctx.Request.GetParameter("p");
        string token = ctx.Request.GetParameter("t");

        UserData user = UserManager.GetUserData(username);
        if (user == null) {
            Log.User.LogWarning("No user found with username {n}, creating a new user.", username);
            user = UserManager.RegisterNewUser(username);

            UserManager.Save();
        }

        if (!user.AllowUse) {
            Log.User.LogWarning("Blocking login of {u}", user);
            await ctx.Response.SendJson(new RAErrorResponse("User login for " + user + " is blocked! Check console if there were any errors when loading user data."));
            return;
        }

        if (token != null) {
            UserManager.RegisterSessionToken(user, token);
        } else {
            token = UserManager.RegisterSessionToken(user);
        }

        RALoginResponse response = new RALoginResponse() {
            Success = true,
            User = user.UserName,
            Token = token,
            Score = user.GetScore(true),
            SoftcoreScore = user.GetScore(false),
            AccountType = "Registered",
            DisplayName = user.UserName
        };

        await ctx.Response.SendJson(response);
    }

    internal static async Task RAGameId(HttpContextBase ctx) {
        string hash = ctx.Request.GetParameter("m");

        GameData game = StaticDataManager.FindGameDataByHash(hash);
        if (game == null) {
            Log.User.LogWarning("ROM Hash {hash} not registered!", hash);
        }

        RAGameIDResponse response = new RAGameIDResponse() {
            Success = true,
            GameID = game?.ID ?? 0
        };

        await ctx.Response.SendJson(response);
    }

    internal static async Task RAPatch(HttpContextBase ctx) {
        //String username = ctx.Request.GetParameter("u");
        //String token = ctx.Request.GetParameter("t");
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("g"));

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            Log.User.LogWarning("Game ID {id} not registered!", gameId);
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        RAPatchResponse response = new RAPatchResponse() {
            Success = true,
            PatchData = game
        };

        await ctx.Response.SendJson(response);
    }

    internal static async Task RAStartSession(HttpContextBase ctx) {
        //String username = ctx.Request.GetParameter("u");
        string token = ctx.Request.GetParameter("t");
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("g"));
        int hardcoreFlag = Int32.Parse(ctx.Request.GetParameter("h")); // 1/0
        //String gamehash = ctx.Request.GetParameter("m");
        //String libraryVersion = ctx.Request.GetParameter("l"); // 11.4

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            Log.User.LogWarning("Game ID {id} not registered!", gameId);
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        UserData user = UserManager.GetUserDataFromToken(token);
        if (user == null) {
            Log.User.LogWarning("Session token not found: {token}!", token);
            await ctx.Response.SendJson(new RAErrorResponse("Session token not found!"));
            return;
        }

        if (!user.GameData.TryGetValue(gameId, out UserGameData userGameData)) {
            Log.User.LogInformation("Creating new progression for {user} in {game}", user, game);
            userGameData = user.RegisterGame(game);
            UserManager.Save();
        }

        userGameData.PlayTimeLastPing = DateTime.Now;
        userGameData.LastPlay = DateTime.Now;

        List<RAStartSessionResponse.RAStartSessionAchievementData> softcore = new List<RAStartSessionResponse.RAStartSessionAchievementData>();
        List<RAStartSessionResponse.RAStartSessionAchievementData> hardcore = new List<RAStartSessionResponse.RAStartSessionAchievementData>();

        foreach (UserAchievementData userAchievement in userGameData.Achievements.Values) {
            if (userAchievement.Status == UserAchievementData.StatusFlag.SoftcoreUnlock) {
                softcore.Add(new RAStartSessionResponse.RAStartSessionAchievementData(userAchievement, false));
            } else if (userAchievement.Status == UserAchievementData.StatusFlag.HardcoreUnlock) {
                hardcore.Add(new RAStartSessionResponse.RAStartSessionAchievementData(userAchievement, true));
            }
        }

        Log.User.LogDebug("Sending {c} softcore unlocks", softcore.Count);
        Log.User.LogDebug("Sending {c} hardcore unlocks", hardcore.Count);

        Log.User.LogInformation("{user} started a session of \"{game}\" in {mode} mode", user, game, hardcoreFlag == 1 ? "Hardcore" : "Softcore");

        RAStartSessionResponse response = new RAStartSessionResponse() {
            Success = true,
            ServerNow = Utils.CurrentUnixSeconds,
            Unlocks = softcore.ToArray(),
            HardcoreUnlocks = hardcore.ToArray()
        };

        await ctx.Response.SendJson(response);
    }

    internal static async Task RAAwardAchievement(HttpContextBase ctx) {
        //String username = ctx.Request.GetParameter("u");
        string token = ctx.Request.GetParameter("t");
        int achievementid = Int32.Parse(ctx.Request.GetParameter("a"));
        int hardcoreFlag = Int32.Parse(ctx.Request.GetParameter("h")); // 1/0
        string gamehash = ctx.Request.GetParameter("m");
        // int secondsSinceUnlock = ctx.Request.GetParameter("o");
        //String verification = ctx.Request.GetParameter("v");

        GameData game = StaticDataManager.FindGameDataByHash(gamehash);
        if (game == null) {
            Log.User.LogWarning("ROM Hash {hash} not registered!", gamehash);
            await ctx.Response.SendJson(new RAErrorResponse("ROM hash is not registered!"));
            return;
        }

        UserData user = UserManager.GetUserDataFromToken(token);
        if (user == null) {
            Log.User.LogWarning("Session token not found: {token}!", token);
            await ctx.Response.SendJson(new RAErrorResponse("Session token not found!"));
            return;
        }

        AchievementData ach = game.GetAchievementById(achievementid);
        if (ach == null) {
            Log.User.LogWarning("Achievement with ID {id} not found in game \"{game}\"!", achievementid, game);
            await ctx.Response.SendJson(new RAErrorResponse("Achievement ID not found!"));
            return;
        }

        UserGameData userGameData = user.GameData[game.ID];

        if (userGameData.Achievements.TryGetValue(achievementid, out UserAchievementData userAchievementData)) {
            if (userAchievementData.Status == UserAchievementData.StatusFlag.HardcoreUnlock || (userAchievementData.Status == UserAchievementData.StatusFlag.SoftcoreUnlock && hardcoreFlag == 0)) {
                Log.User.LogWarning("{user} sent unlock for achievement \"{ach}\" in \"{game}\", but already has it! (status={s},hardcore submission={hc})", user, ach, game, userAchievementData.Status, hardcoreFlag);
                await ctx.Response.SendJson(new RAErrorResponse("User already has this achievement"));
                return;
            }
        }

        userAchievementData = userGameData.UnlockAchievement(achievementid, hardcoreFlag == 1);

        Log.User.LogInformation("{user} has unlocked \"{ach}\" in \"{game}\" in {mode} mode!", user, ach, game, hardcoreFlag == 1 ? "Hardcore" : "Softcore");
        UserManager.Save();

        LiveTicker.BroadcastUnlock(game.ID, (uint)user.ID, userAchievementData);
        LiveTicker.BroadcastPing(LiveTicker.LiveTickerEventPing.PingType.AchievementUnlock);
        CaptureManager.StartCapture(game, user, ach);

        int totalAchievementCount = game.GetAchievementCount();
        int userAchieved = userGameData.Achievements.Count(a => a.Value.Status == (hardcoreFlag == 1 ? UserAchievementData.StatusFlag.HardcoreUnlock : UserAchievementData.StatusFlag.SoftcoreUnlock));

        RAUnlockResponse response = new RAUnlockResponse() {
            Success = true,
            AchievementID = achievementid,
            Score = user.GetScore(true),
            SoftcoreScore = user.GetScore(false),
            AchievementsRemaining = totalAchievementCount - userAchieved
        };

        await ctx.Response.SendJson(response);
    }

    internal static async Task RAPing(HttpContextBase ctx) {
        //String username = ctx.Request.GetParameter("u");
        string token = ctx.Request.GetParameter("t");
        //uint gameId = UInt32.Parse(ctx.Request.GetParameter("g"));
        string gameHash = ctx.Request.GetParameter("x");
        string statusMessage = ctx.Request.GetParameter("m");
        //int hardcoreFlag = Int32.Parse(ctx.Request.GetParameter("h")); // 1/0
        // int secondsSinceUnlock = ctx.Request.GetParameter("o");

        GameData game = StaticDataManager.FindGameDataByHash(gameHash);
        if (game == null) {
            Log.User.LogWarning("ROM Hash {hash} not registered!", gameHash);
            await ctx.Response.SendJson(new RAErrorResponse("ROM hash is not registered!"));
            return;
        }

        UserData user = UserManager.GetUserDataFromToken(token);
        if (user == null) {
            Log.User.LogWarning("Session token not found: {token}!", token);
            await ctx.Response.SendJson(new RAErrorResponse("Session token not found!"));
            return;
        }

        user.CurrentGameId = game.ID;

        UserGameData userGameData = user.GameData[game.ID];

        userGameData.PlayTimeApprox += DateTime.Now - userGameData.PlayTimeLastPing.GetValueOrDefault(DateTime.Now);
        userGameData.PlayTimeLastPing = DateTime.Now;
        userGameData.LastPresence = statusMessage;
        if (userGameData.PresenceHistory == null) { // 1.0 backcompat
            userGameData.PresenceHistory = new List<PresenceHistory>();
        }

        userGameData.PresenceHistory.Add(new PresenceHistory(DateTime.Now, statusMessage));

        int limit = Program.Config.GetInt("LAHEE", "PresenceHistoryLimit");
        while (limit > -1 && userGameData.PresenceHistory.Count > limit) {
            userGameData.PresenceHistory.RemoveAt(0);
        }

        UserManager.Save();

        LiveTicker.BroadcastPing(LiveTicker.LiveTickerEventPing.PingType.Time);

        RAErrorResponse response = new RAErrorResponse(null) {
            Success = true
        };

        await ctx.Response.SendJson(response);
    }

    internal static async Task RASubmitLeaderboardEntry(HttpContextBase ctx) {
        //String username = ctx.Request.GetParameter("u");
        string token = ctx.Request.GetParameter("t");
        int leaderboardId = Int32.Parse(ctx.Request.GetParameter("i"));
        int score = Int32.Parse(ctx.Request.GetParameter("s"));
        string gamehash = ctx.Request.GetParameter("m");
        // int secondsSinceUnlock = ctx.Request.GetParameter("o");
        // uint gameId = UInt32.Parse(ctx.Request.GetParameter("g"));
        //String verification = ctx.Request.GetParameter("v");

        GameData game = StaticDataManager.FindGameDataByHash(gamehash);
        if (game == null) {
            Log.User.LogWarning("ROM Hash {hash} not registered!", gamehash);
            await ctx.Response.SendJson(new RAErrorResponse("ROM hash is not registered!"));
            return;
        }

        UserData user = UserManager.GetUserDataFromToken(token);
        if (user == null) {
            Log.User.LogWarning("Session token not found: {token}!", token);
            await ctx.Response.SendJson(new RAErrorResponse("Session token not found!"));
            return;
        }

        UserGameData userGameData = user.GameData[game.ID];

        LeaderboardData leaderboardData = game.GetLeaderboardById(leaderboardId);
        if (leaderboardData == null) {
            Log.User.LogWarning("Leaderboard with ID {id} not found in game \"{game}\"!", leaderboardId, game);
            await ctx.Response.SendJson(new RAErrorResponse("Leaderboard ID not found!"));
            return;
        }

        if (userGameData.LeaderboardEntries == null) { // backcompat
            userGameData.LeaderboardEntries = new ConcurrentDictionary<int, List<UserLeaderboardData>>();
        }

        if (!userGameData.LeaderboardEntries.ContainsKey(leaderboardId)) {
            userGameData.LeaderboardEntries[leaderboardId] = new List<UserLeaderboardData>();
        }

        userGameData.LeaderboardEntries[leaderboardId].Add(new UserLeaderboardData() {
            LeaderboardID = leaderboardId,
            Score = score,
            RecordDate = Utils.CurrentUnixSeconds,
            PlayTime = userGameData.PlayTimeApprox + (DateTime.Now - userGameData.PlayTimeLastPing.GetValueOrDefault(DateTime.Now))
        });

        Log.User.LogInformation("{user} recorded a score of {score} on the leaderboard \"{lb}\" in \"{game}\"", user, score, leaderboardData, game);
        UserManager.Save();

        LiveTicker.BroadcastPing(LiveTicker.LiveTickerEventPing.PingType.LeaderboardRecorded);

        RALeaderboardResponse response = new RALeaderboardResponse() {
            Success = true,
            Score = score,
            BestScore = userGameData.LeaderboardEntries[leaderboardId].Select(r => r.Score).Max(),
            RankInfo = new RALeaderboardResponse.RankObject() {
                NumEntries = 1, // out of scope
                Rank = 1
            },
            TopEntries = new RALeaderboardResponse.TopObject[0], // out of scope
            Response = new RALeaderboardResponseV2() {
                Success = true,
                LBData = leaderboardData,
                Score = score,
                ScoreFormatted = score.ToString(), // TODO?
                BestScore = userGameData.LeaderboardEntries[leaderboardId].Select(r => r.Score).Max(),
                RankInfo = new RALeaderboardResponse.RankObject() {
                    NumEntries = 1, // out of scope
                    Rank = 1
                },
                TopEntries = new RALeaderboardResponse.TopObject[0], // out of scope
                TopEntriesFriends = new RALeaderboardResponse.TopObject[0], // out of scope
            }
        };

        await ctx.Response.SendJson(response);
    }

    internal static async Task LaheeInfo(HttpContextBase ctx) {
        bool extendedData = ctx.Request.GetParameter("extended_data") == "true";
        try {
            LaheeResponse response = new LaheeResponse() {
                version = Program.NAME,
                games = StaticDataManager.GetAllGameData().ToArray(),
                users = UserManager.GetAllUserData(),
                comments = StaticDataManager.GetAllUserComments(),
                notifications = Program.Notifications.ToArray(),
                achievements_extended = extendedData ? StaticDataManager.GetAllExtendedAchievementData() : null
            };
            await ctx.Response.SendJson(response);
        } catch (Exception ex) {
            Log.Network.LogError(ex, "Error loading data");
            await ctx.Response.SendJson(new RAErrorResponse("Internal server error loading data"));
        }
    }

    internal static async Task LaheeUserInfo(HttpContextBase ctx) {
        string user = ctx.Request.GetParameter("user");
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));

        UserData userData = UserManager.GetUserData(user);
        if (userData == null) {
            await ctx.Response.SendJson(new RAErrorResponse("User does not exist!"));
            return;
        }

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        userData.GameData.TryGetValue(gameId, out UserGameData userGameData);

        LaheeUserResponse response = new LaheeUserResponse() {
            current_game_id = userData.CurrentGameId,
            game_status = userGameData?.LastPresence,
            last_ping = userGameData?.PlayTimeLastPing,
            last_play = userGameData?.LastPlay,
            play_time = userGameData?.PlayTimeApprox,
            achievements = userGameData?.Achievements.ToDictionary() ?? []
        };

        await ctx.Response.SendJson(response);
    }

    internal static async Task LaheeFetchComments(HttpContextBase ctx) {
        string user = ctx.Request.GetParameter("user");
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));
        int achievementId = Int32.Parse(ctx.Request.GetParameter("aid"));

        UserData userData = UserManager.GetUserData(user);
        if (userData == null) {
            await ctx.Response.SendJson(new RAErrorResponse("User does not exist!"));
            return;
        }

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        AchievementData ach = game.GetAchievementById(achievementId);
        if (ach == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Achievement ID not found!"));
            return;
        }

        try {
            RAOfficialServer.FetchComments(gameId, ach.ID);
        } catch (ProtocolException e) {
            Log.RCheevos.LogError(e.Message);
            await ctx.Response.SendJson(new RAErrorResponse(e.Message));
        } catch (Exception e) {
            Log.RCheevos.LogError(e, "Exception while downloading comments for {g}/{a}", game, ach);
            await ctx.Response.SendJson(new RAErrorResponse("Downloading comments from official RA server failed"));
            return;
        }

        LaheeFetchCommentsResponse response = new LaheeFetchCommentsResponse() {
            Success = true,
            Comments = StaticDataManager.GetAllUserComments()
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task LaheeWriteComment(HttpContextBase ctx) {
        string user = ctx.Request.GetParameter("user");
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));
        int achievementId = Int32.Parse(ctx.Request.GetParameter("aid"));
        string comment = ctx.Request.GetParameter("comment");

        UserData userData = UserManager.GetUserData(user);
        if (userData == null) {
            await ctx.Response.SendJson(new RAErrorResponse("User does not exist!"));
            return;
        }

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        AchievementData ach = game.GetAchievementById(achievementId);
        if (ach == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Achievement ID not found!"));
            return;
        }

        StaticDataManager.AddComment(userData, game, ach, comment);

        LaheeFetchCommentsResponse response = new LaheeFetchCommentsResponse() {
            Success = true,
            Comments = StaticDataManager.GetAllUserComments()
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task LaheeDeleteComment(HttpContextBase ctx) {
        string uuid = ctx.Request.GetParameter("uuid");
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        if (!StaticDataManager.DeleteComment(game, uuid)) {
            await ctx.Response.SendJson(new RAErrorResponse("Comment ID not found"));
            return;
        }

        LaheeFetchCommentsResponse response = new LaheeFetchCommentsResponse() {
            Success = true,
            Comments = StaticDataManager.GetAllUserComments()
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task LaheeFlagImportant(HttpContextBase ctx) {
        string user = ctx.Request.GetParameter("user");
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));
        int achievementId = Int32.Parse(ctx.Request.GetParameter("aid"));

        UserData userData = UserManager.GetUserData(user);
        if (userData == null) {
            await ctx.Response.SendJson(new RAErrorResponse("User does not exist!"));
            return;
        }

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        AchievementData ach = game.GetAchievementById(achievementId);
        if (ach == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Achievement ID not found!"));
            return;
        }

        UserGameData userGameData = userData.GameData[game.ID];
        if (userGameData.FlaggedAchievements == null) {
            userGameData.FlaggedAchievements = new List<int>();
        }

        bool isFlagged = userGameData.FlaggedAchievements.Contains(ach.ID);
        if (isFlagged) {
            userGameData.FlaggedAchievements.Remove(ach.ID);
        } else {
            userGameData.FlaggedAchievements.Add(ach.ID);
        }

        UserManager.Save();

        LaheeFlagImportantResponse response = new LaheeFlagImportantResponse() {
            Success = true,
            Flagged = userGameData.FlaggedAchievements
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task LaheeTriggerFetch(HttpContextBase ctx) {
        string gameid = ctx.Request.GetParameter("gameid");
        string @override = ctx.Request.GetParameter("override");
        bool unofficial = ctx.Request.GetParameter("unofficial") == "true";

        RAOfficialServer.FetchData(gameid, @override, unofficial);

        RAAnyResponse response = new RAAnyResponse() {
            Success = true
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task RAAchievementSets(HttpContextBase ctx) {
        //String username = ctx.Request.GetParameter("u");
        string token = ctx.Request.GetParameter("t");
        string gameHash = ctx.Request.GetParameter("m");
        uint gameId = 0;
        if (ctx.Request.GetParameter("g") != null) {
            gameId = UInt32.Parse(ctx.Request.GetParameter("g"));
        }

        GameData game = gameId > 0 ? StaticDataManager.FindGameDataById(gameId) : StaticDataManager.FindGameDataByHash(gameHash);
        if (game == null) {
            Log.User.LogWarning("Game {hash} not registered!", gameId > 0 ? gameId : gameHash);
            await ctx.Response.SendJson(new RAErrorResponse("ROM hash is not registered!"));
            return;
        }

        UserData user = UserManager.GetUserDataFromToken(token);
        if (user == null) {
            Log.User.LogWarning("Session token not found: {token}!", token);
            await ctx.Response.SendJson(new RAErrorResponse("Session token not found!"));
            return;
        }

        List<SetData> sets;
        if (Program.Config.GetBool("LAHEE", "LoadAsSingleSet")) {
            sets = new List<SetData>() {
                new SetData() {
                    Achievements = game.GetAllAchievements().ToList(),
                    Leaderboards = game.GetAllLeaderboards().ToList(),
                    AchievementSetId = 1,
                    GameId = StaticDataManager.RAIntegrationAssertionWorkaround(game.ID),
                    Title = game.Title,
                    ImageIconUrl = game.ImageIconURL,
                    Type = SetType.core
                }
            };
        } else {
            sets = game.AchievementSets;
        }

        if (Program.Config.GetBool("LAHEE", "LoadUnofficialAsOfficial")) {
            sets = sets.Copy();
            foreach (AchievementData achievementData in sets.SelectMany(s => s.Achievements).Where(a => (a.Flags & AchievementFlags.Unofficial) != 0)) {
                achievementData.Flags &= ~AchievementFlags.Unofficial;
                achievementData.Flags |= AchievementFlags.Official;
            }
        }

        RAPatchResponseV2 response = new RAPatchResponseV2() {
            Success = true,
            GameId = game.ID,
            Title = game.Title,
            ImageIconUrl = game.ImageIconURL,
            RichPresenceGameId = game.ID,
            RichPresencePatch = game.RichPresencePatch,
            ConsoleId = game.ConsoleID,
            Sets = sets
        };

        await ctx.Response.SendJson(response);
    }

    internal static async Task RALatestIntegration(HttpContextBase ctx) {
        RALatestIntegrationResponse response = new RALatestIntegrationResponse() {
            Success = true,
            LatestVersion = "1.0.0.0",
            MinimumVersion = "1.0.0.0",
            LatestVersionUrl = "http://0.0.0.0",
            LatestVersionUrlX64 = "http://0.0.0.0"
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task RACodeNotes2(HttpContextBase ctx) {
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("g"));

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            Log.User.LogWarning("Game ID {id} not registered!", gameId);
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        if (Program.Config.GetBool("LAHEE", "RAFetch", "AutoUpdateCodeNotes")) {
            try {
                if (game.CodeNotes == null || game.CodeNotes.Count == 0) {
                    if (RAOfficialServer.CanFetch) {
                        List<CodeNote> codeNotes = RAOfficialServer.FetchCodeNotes(game);
                        if (codeNotes == null) {
                            throw new ProtocolException("Internal error while downloading code notes");
                        }
                    } else {
                        Log.RCheevos.LogWarning("Not downloading code notes, RAFetch is not configured correctly");
                    }
                }
            } catch (ProtocolException e) {
                Log.RCheevos.LogError(e.Message);
                await ctx.Response.SendJson(new RAErrorResponse(e.Message));
            } catch (Exception e) {
                Log.RCheevos.LogError(e, "Exception while downloading code notes for {g}", game);
                await ctx.Response.SendJson(new RAErrorResponse("Downloading code notes from official RA server failed"));
                return;
            }
        } else {
            Log.RCheevos.LogInformation("Auto-updating code notes is disabled");
        }

        RACodeNotesResponse response = new RACodeNotesResponse() {
            Success = true,
            CodeNotes = game.CodeNotes
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task RARichPresencePatch(HttpContextBase ctx) {
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("g"));

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            Log.User.LogWarning("Game ID {id} not registered!", gameId);
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        RARichPresencePatchResponse response = new RARichPresencePatchResponse() {
            Success = true,
            RichPresencePatch = game.RichPresencePatch
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task RABadgeIter(HttpContextBase ctx) {
        RABadgeIterResponse response = new RABadgeIterResponse() {
            Success = true,
            FirstBadge = 1,
            NextBadge = 1
        }; // TODO: ?????
        await ctx.Response.SendJson(response);
    }

    internal static async Task RAUploadAchievement(HttpContextBase ctx) {
        string token = ctx.Request.GetParameter("t");
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("g"));

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            Log.User.LogWarning("Game ID {id} not registered!", gameId);
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        UserData user = UserManager.GetUserDataFromToken(token);
        if (user == null) {
            Log.User.LogWarning("Session token not found: {token}!", token);
            await ctx.Response.SendJson(new RAErrorResponse("Session token not found!"));
            return;
        }

        Log.Data.LogInformation("Updating achievement: {aid}", ctx.Request.GetParameter("a"));

        int achievementId = Int32.Parse(ctx.Request.GetParameter("a") ?? "-1");
        string title = ctx.Request.GetParameter("n");
        string text = ctx.Request.GetParameter("d");
        int points = Int32.Parse(ctx.Request.GetParameter("z"));
        string type = ctx.Request.GetParameter("x");
        string code = ctx.Request.GetParameter("m");
        int flag = Int32.Parse(ctx.Request.GetParameter("f"));
        string icon = ctx.Request.GetParameter("b");

        if (achievementId <= 0) {
            achievementId = StaticDataManager.AssignNextCustomAchievementId();
        }

        string badgeDirectory = Program.Config.Get("LAHEE", "BadgeDirectory");

        AchievementData existing = game.GetAchievementById(achievementId);

        AchievementData ach = new AchievementData {
            ID = achievementId,
            MemAddr = code,
            Title = title,
            Description = text,
            Points = points,
            Author = existing?.Author ?? user.UserName,
            Modified = Utils.CurrentUnixSeconds,
            Created = existing?.Created ?? Utils.CurrentUnixSeconds,
            BadgeName = icon,
            Flags = (AchievementFlags)flag,
            Rarity = existing?.Rarity ?? 0,
            RarityHardcore = existing?.RarityHardcore ?? 0,
            BadgeURL = "/" + badgeDirectory + "/" + icon + ".png",
            BadgeLockedURL = "/" + badgeDirectory + "/" + icon + "_lock.png"
        };

        ach.Type = Enum.TryParse(type, out AchievementType t) ? t : null;

        game.DeleteAchievementById(achievementId);
        game.GetCoreAchievementSet()?.Achievements?.Add(ach);
        StaticDataManager.SaveSingleAchievement(game, ach);

        Log.Network.LogTrace("Response id: {id}", achievementId);
        RAUploadAchievementResponse response = new RAUploadAchievementResponse() {
            Success = true,
            AchievementID = achievementId,
            Error = ""
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task LaheeGetAchievementCode(HttpContextBase ctx) {
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));
        uint achievementId = UInt32.Parse(ctx.Request.GetParameter("aid"));

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        AchievementData ach = game.GetAchievementById(achievementId);
        if (ach == null) {
            Log.User.LogWarning("Achievement with ID {id} not found in game \"{game}\"!", achievementId, game);
            await ctx.Response.SendJson(new RAErrorResponse("Achievement ID not found!"));
            return;
        }

        if (Program.Config.GetBool("LAHEE", "RAFetch", "AutoUpdateCodeNotes")) {
            try {
                if (game.CodeNotes == null || game.CodeNotes.Count == 0) {
                    if (RAOfficialServer.CanFetch) {
                        List<CodeNote> codeNotes = RAOfficialServer.FetchCodeNotes(game);
                        if (codeNotes == null) {
                            throw new ProtocolException("Internal error while downloading code notes");
                        }
                    } else {
                        Log.RCheevos.LogWarning("Not downloading code notes, RAFetch is not configured correctly");
                    }
                }
            } catch (ProtocolException e) {
                Log.RCheevos.LogError(e.Message);
                await ctx.Response.SendJson(new RAErrorResponse(e.Message));
            } catch (Exception e) {
                Log.RCheevos.LogError(e, "Exception while downloading code notes for {g}", game);
                await ctx.Response.SendJson(new RAErrorResponse("Downloading code notes from official RA server failed"));
                return;
            }
        } else {
            Log.RCheevos.LogInformation("Auto-updating code notes is disabled");
        }

        Trigger trigger;
        try {
            trigger = Trigger.Deserialize(ach.MemAddr);
            if (trigger == null) {
                throw new NullReferenceException("Trigger deserialization failed");
            }
        } catch (Exception e) {
            Log.RCheevos.LogError(e.Message);
            await ctx.Response.SendJson(new RAErrorResponse(e.Message));
            return;
        }

        LaheeAchievementCodeResponse response = new LaheeAchievementCodeResponse() {
            Success = true,
            CodeNotes = game.CodeNotes,
            TriggerGroups = trigger.Groups.ToArray()
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task RAHashLibrary(HttpContextBase ctx) {
        uint consoleId = UInt32.Parse(ctx.Request.GetParameter("c"));

        Dictionary<String, UInt32> hashes = new Dictionary<String, UInt32>();
        foreach (GameData game in StaticDataManager.GetAllGameData()) {
            if (game.ConsoleID == consoleId) {
                foreach (string hash in game.ROMHashes) {
                    hashes.Add(hash, game.ID);
                }
            }
        }

        RAHashLibraryResponse response = new RAHashLibraryResponse() {
            Success = true,
            MD5List = hashes
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task RAAllProgress(HttpContextBase ctx) {
        //String username = ctx.Request.GetParameter("u");
        //string token = ctx.Request.GetParameter("t");
        uint consoleId = UInt32.Parse(ctx.Request.GetParameter("c"));

        Dictionary<UInt32, RAAllProgressResponse.Progress> dict = new Dictionary<UInt32, RAAllProgressResponse.Progress>();
        foreach (GameData game in StaticDataManager.GetAllGameData()) {
            if (game.ConsoleID == consoleId) {
                dict.Add(game.ID, new RAAllProgressResponse.Progress() {
                    Achievements = game.GetAchievementCount()
                });
            }
        }

        RAAllProgressResponse response = new RAAllProgressResponse() {
            Success = true,
            Response = dict
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task RAGameInfoList(HttpContextBase ctx) {
        uint[] gameIds = ctx.Request.GetParameter("g").Split(',').Select(UInt32.Parse).ToArray();

        RAGameInfoListResponse response = new RAGameInfoListResponse() {
            Success = true,
            Response = gameIds.Select(StaticDataManager.FindGameDataById).Where(game => game != null).ToArray()
        };
        await ctx.Response.SendJson(response);
    }

    internal static async Task LaheeAdminCommand(HttpContextBase ctx) {
        string userName = ctx.Request.GetParameter("user");
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));
        int achievementId = Int32.Parse(ctx.Request.GetParameter("aid"));
        bool hardcore = ctx.Request.GetParameter("hardcore") == "true";
        String mode = ctx.Request.GetParameter("mode");

        String error = null;

        UserData user = UserManager.GetUserData(userName);
        GameData game = StaticDataManager.FindGameDataById(gameId);
        AchievementData ach = game?.GetAchievementById(achievementId);

        if (user == null) {
            error = "User not found";
        } else if (game == null) {
            error = "Game not found";
        } else if (mode == "lock") {
            if (ach != null) {
                if (!user.GameData.TryGetValue(gameId, out UserGameData userGameData)) {
                    userGameData = user.RegisterGame(game);
                }

                if (!userGameData.Achievements.TryGetValue(achievementId, out UserAchievementData userAchievementData) || userAchievementData.Status != UserAchievementData.StatusFlag.Locked) {
                    userGameData.LockAchievement(achievementId);

                    Log.Main.LogInformation("{u} locked achievement \"{a}\" of game \"{g}\" from danger zone", user, ach, game);
                } else {
                    error = "Achievement is not unlocked";
                }
            } else {
                error = "Achievement not found";
            }
        } else if (mode == "unlock") {
            if (ach != null) {
                if (!user.GameData.TryGetValue(gameId, out UserGameData userGameData)) {
                    userGameData = user.RegisterGame(game);
                }

                userGameData.UnlockAchievement(achievementId, hardcore);

                Log.Main.LogInformation("{u} unlocked achievement \"{a}\" of game \"{g}\" from danger zone", user, ach, game);
            } else {
                error = "Achievement not found";
            }
        } else if (mode == "lock_all") {
            if (user.GameData.TryGetValue(gameId, out UserGameData userGameData)) {
                userGameData.Achievements.Clear();

                Log.Main.LogInformation("{u} reset all achievements of game \"{g}\" from danger zone", user, ach);
            } else {
                error = "No progression for this game found";
            }
        } else if (mode == "delete_all") {
            if (user.GameData.Remove(gameId)) {
                Log.Main.LogInformation("{u} reset all user data of game \"{g}\" from danger zone", user, ach);
            } else {
                error = "No progression for this game found";
            }
        } else {
            error = "Unknown operation: " + mode;
        }

        if (error != null) {
            Log.Main.LogError("Admin operation failed with: " + error);
        } else {
            LiveTicker.BroadcastPing(LiveTicker.LiveTickerEventPing.PingType.AchievementUnlock);
            LiveTicker.BroadcastPing(LiveTicker.LiveTickerEventPing.PingType.Time);
            UserManager.Save();
        }

        await ctx.Response.SendJson(new RAErrorResponse(error) {
            Success = error == null
        });
    }

    internal static async Task LaheeGetAchievementCodeDump(HttpContextBase ctx) {
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        try {
            RAOfficialServer.TryAutoFetchCodeNotes(game);
        } catch (ProtocolException e) {
            Log.RCheevos.LogError(e.Message);
            await ctx.Response.SendJson(new RAErrorResponse(e.Message));
        } catch (Exception e) {
            Log.RCheevos.LogError(e, "Exception while downloading code notes for {g}", game);
            await ctx.Response.SendJson(new RAErrorResponse("Downloading code notes from official RA server failed"));
            return;
        }

        StringBuilder sb = new StringBuilder();

        sb.AppendLine("LAHEE Achievement Code Dump");
        sb.AppendLine(game.ToString());
        sb.AppendLine();

        foreach (SetData set in game.AchievementSets) {
            sb.AppendLine(set.ToString());
            sb.AppendLine();

            foreach (AchievementData ach in set.Achievements) {
                sb.AppendLine(ach.ToString());
                sb.AppendLine();

                Trigger trigger;
                try {
                    trigger = Trigger.Deserialize(ach.MemAddr);
                    if (trigger == null) {
                        throw new NullReferenceException("Trigger deserialization failed");
                    }
                } catch (Exception e) {
                    Log.RCheevos.LogError(e.Message);
                    sb.AppendLine("Error");
                    continue;
                }

                RequirementGroup[] groups = trigger.Groups.ToArray();
                for (int i = 0; i < groups.Length; i++) {
                    sb.AppendLine(i == 0 ? "- Core - " : " - Alt " + i + " -");

                    foreach (Requirement req in groups[i].Requirements) {
                        sb.AppendLine($"{req.Type} / {req.Left.Type} {req.Left.Size} = {req.Left.Value} (0x{req.Left.Value.ToString("X")}, {(game.GetCodeNote(req.Left.Value) ?? "No notes").Split("\r\n")[0]}) {req.Operator.ToOperatorString()} {req.Right.Type} {req.Right.Size} = {req.Right.Value} (0x{req.Right.Value.ToString("X")}, {(game.GetCodeNote(req.Right.Value) ?? "No notes").Split("\r\n")[0]})");
                    }

                    sb.AppendLine();
                }

                sb.AppendLine();
            }

            sb.AppendLine();
        }

        await ctx.Response.Send(sb.ToString());
    }

    internal static async Task LaheeEditDelete(HttpContextBase ctx) {
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));
        int achievementId = Int32.Parse(ctx.Request.GetParameter("aid"));
        int groupIndex = Int32.Parse(ctx.Request.GetParameter("groupindex"));
        int requirementIndex = Int32.Parse(ctx.Request.GetParameter("requirementindex"));

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        AchievementData ach = game.GetAchievementById(achievementId);
        if (ach == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Achievement is not registered!"));
            return;
        }

        SetData set = game.GetAchievementSetWith(ach.ID);
        if (game.FileSource == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Achievements from legacy files or merged sets cannot be edited"));
            return;
        }

        Trigger trigger;
        try {
            trigger = Trigger.Deserialize(ach.MemAddr);
            if (trigger == null) {
                throw new NullReferenceException("Trigger deserialization failed");
            }
        } catch (Exception e) {
            Log.RCheevos.LogError(e.Message);
            await ctx.Response.SendJson(new RAErrorResponse(e.Message));
            return;
        }

        RequirementGroup group = trigger.Groups.ToArray()[groupIndex];
        List<Requirement> list = group.Requirements.ToList();
        list.RemoveAt(requirementIndex);
        SetRequirements(group, list);

        Log.Data.LogInformation("Overwriting achievement code for " + ach);
        ach.MemAddr = trigger.Serialize(new SerializationContext());

        StaticDataManager.SaveAchievementData(game);

        await ctx.Response.SendJson(new RAAnyResponse() {
            Success = true
        });
    }

    internal static async Task LaheeEditUpdate(HttpContextBase ctx) {
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));
        int achievementId = Int32.Parse(ctx.Request.GetParameter("aid"));
        int groupIndex = Int32.Parse(ctx.Request.GetParameter("groupindex"));
        int requirementIndex = Int32.Parse(ctx.Request.GetParameter("requirementindex"));

        int reqTrigger = Int32.Parse(ctx.Request.GetParameter("trigger"));
        int reqLType = Int32.Parse(ctx.Request.GetParameter("ltype"));
        int reqLSize = Int32.Parse(ctx.Request.GetParameter("lsize"));
        uint reqLValue = UInt32.Parse(ctx.Request.GetParameter("lvalue"));
        int reqOperator = Int32.Parse(ctx.Request.GetParameter("operator"));
        int reqRType = Int32.Parse(ctx.Request.GetParameter("rtype"));
        int reqRSize = Int32.Parse(ctx.Request.GetParameter("rsize"));
        uint reqRValue = UInt32.Parse(ctx.Request.GetParameter("rvalue"));
        uint reqHitCount = UInt32.Parse(ctx.Request.GetParameter("hitcount"));

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        AchievementData ach = game.GetAchievementById(achievementId);
        if (ach == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Achievement is not registered!"));
            return;
        }

        SetData set = game.GetAchievementSetWith(ach.ID);
        if (game.FileSource == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Achievements from legacy files or merged sets cannot be edited"));
            return;
        }

        Trigger trigger;
        try {
            trigger = Trigger.Deserialize(ach.MemAddr);
            if (trigger == null) {
                throw new NullReferenceException("Trigger deserialization failed");
            }
        } catch (Exception e) {
            Log.RCheevos.LogError(e.Message);
            await ctx.Response.SendJson(new RAErrorResponse(e.Message));
            return;
        }

        RequirementGroup group = trigger.Groups.ToArray()[groupIndex];
        List<Requirement> list = group.Requirements.ToList();

        Requirement req;
        if (requirementIndex > -1) {
            req = list[requirementIndex];
        } else {
            req = new Requirement();
            list.Add(req);
        }

        req.Type = (RequirementType)reqTrigger;
        req.Operator = (RequirementOperator)reqOperator;
        req.HitCount = reqHitCount;
        req.Left = new Field() {
            Type = (FieldType)reqLType,
            Size = (FieldSize)reqLSize,
            Value = reqLValue
        };
        req.Right = new Field() {
            Type = (FieldType)reqRType,
            Size = (FieldSize)reqRSize,
            Value = reqRValue
        };

        SetRequirements(group, list);

        Log.Data.LogInformation("Overwriting achievement code for " + ach);
        ach.MemAddr = trigger.Serialize(new SerializationContext());

        StaticDataManager.SaveAchievementData(game);

        await ctx.Response.SendJson(new RAAnyResponse() {
            Success = true
        });
    }

    private static void SetRequirements(RequirementGroup group, List<Requirement> list) {
        // sigh
        group.GetType().GetProperty(nameof(group.Requirements)).SetValue(group, list);
    }

    internal static async Task LaheeEditInfo(HttpContextBase ctx) {
        uint gameId = UInt32.Parse(ctx.Request.GetParameter("gameid"));
        int achievementId = Int32.Parse(ctx.Request.GetParameter("aid"));

        String name = ctx.Request.GetParameter("name");
        String desc = ctx.Request.GetParameter("desc");
        int points = Int32.Parse(ctx.Request.GetParameter("points"));

        GameData game = StaticDataManager.FindGameDataById(gameId);
        if (game == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Game ID is not registered!"));
            return;
        }

        AchievementData ach = game.GetAchievementById(achievementId);
        if (ach == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Achievement is not registered!"));
            return;
        }

        if (game.FileSource == null) {
            await ctx.Response.SendJson(new RAErrorResponse("Achievements from legacy files or merged sets cannot be edited"));
            return;
        }

        ach.Title = name;
        ach.Description = desc;
        ach.Points = points;

        StaticDataManager.SaveAchievementData(game);

        await ctx.Response.SendJson(new RAAnyResponse() {
            Success = true
        });
    }
}