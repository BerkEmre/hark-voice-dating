using System.Text.Json.Serialization;
using FirebaseAdmin;
using Google.Apis.Auth.OAuth2;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Hark.Api.Auth;
using Hark.Api.Data;
using Hark.Api.Endpoints;
using Hark.Api.Hubs;
using Hark.Api.Options;
using Hark.Api.Services;
using Hark.Api.Workers;
using StackExchange.Redis;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOpenApi();
builder.Services.AddSignalR();
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
});

builder.Services.Configure<LiveKitOptions>(
    builder.Configuration.GetSection(LiveKitOptions.SectionName));
builder.Services.Configure<MatchSettingsOptions>(
    builder.Configuration.GetSection(MatchSettingsOptions.SectionName));
builder.Services.Configure<ApnsOptions>(
    builder.Configuration.GetSection(ApnsOptions.SectionName));
builder.Services.Configure<SmtpOptions>(
    builder.Configuration.GetSection(SmtpOptions.SectionName));

// PostgreSQL & EF Core
var postgresConnectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? "Host=localhost;Port=5432;Database=hark;Username=hark;Password=hark_dev_password";

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(postgresConnectionString));

// Firebase Admin SDK initialization
var firebaseCredentialsPath = Environment.GetEnvironmentVariable("FIREBASE_CREDENTIALS_PATH")
    ?? builder.Configuration["Firebase:CredentialsPath"];

if (FirebaseApp.DefaultInstance is null &&
    !string.IsNullOrWhiteSpace(firebaseCredentialsPath) &&
    File.Exists(firebaseCredentialsPath))
{
    FirebaseApp.Create(new AppOptions
    {
        Credential = GoogleCredential.FromFile(firebaseCredentialsPath),
    });
}

builder.Services.AddAuthentication(FirebaseAuthenticationHandler.SchemeName)
    .AddScheme<AuthenticationSchemeOptions, FirebaseAuthenticationHandler>(
        FirebaseAuthenticationHandler.SchemeName,
        _ => { });

builder.Services.AddAuthorization();

var redisConnectionString = builder.Configuration.GetValue<string>("Redis:ConnectionString")
    ?? "localhost:6379";

builder.Services.AddSingleton<IConnectionMultiplexer>(_ =>
{
    var options = ConfigurationOptions.Parse(redisConnectionString);
    options.AbortOnConnectFail = false;
    return ConnectionMultiplexer.Connect(options);
});

builder.Services.AddSingleton<IConnectionTracker, ConnectionTracker>();
builder.Services.AddSingleton<IBlockCacheService, BlockCacheService>();
builder.Services.AddSingleton<IEmailService, SmtpEmailService>();
builder.Services.AddSingleton<IPushNotificationService, PushNotificationService>();
builder.Services.AddSingleton<IPendingMatchManager, PendingMatchManager>();
builder.Services.AddSingleton<IDirectInviteManager, DirectInviteManager>();
builder.Services.AddSingleton<IMatchmakingService, RedisMatchmakingService>();
builder.Services.AddSingleton<ILiveKitService, LiveKitService>();
builder.Services.AddSingleton<IRoomManager, RoomManager>();
builder.Services.AddHostedService<MatchmakingWorker>();

const string FrontendCorsPolicy = "FrontendCors";
builder.Services.AddCors(options =>
{
    options.AddPolicy(FrontendCorsPolicy, policy =>
    {
        if (builder.Environment.IsDevelopment())
        {
            policy.SetIsOriginAllowed(_ => true)
                .AllowAnyHeader()
                .AllowAnyMethod()
                .AllowCredentials();
        }
        else
        {
            policy.WithOrigins(
                    "http://localhost:5173",
                    "http://localhost:5174",
                    "https://psyko.nichure.com")
                .AllowAnyHeader()
                .AllowAnyMethod()
                .AllowCredentials();
        }
    });
});

var app = builder.Build();

// Apply pending EF Core migrations automatically on startup
if (!EF.IsDesignTime)
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    db.Database.Migrate();
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseCors(FrontendCorsPolicy);
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
app.MapProfileEndpoints();
app.MapDeviceEndpoints();
app.MapModerationEndpoints();
app.MapHub<MatchHub>("/hubs/match");

app.Run();
