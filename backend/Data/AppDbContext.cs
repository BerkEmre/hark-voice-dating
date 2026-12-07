using Microsoft.EntityFrameworkCore;
using Hark.Api.Models;

namespace Hark.Api.Data;

public sealed class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options)
    {
    }

    public DbSet<UserProfile> UserProfiles => Set<UserProfile>();
    public DbSet<DeviceToken> DeviceTokens => Set<DeviceToken>();
    public DbSet<UserBlock> UserBlocks => Set<UserBlock>();
    public DbSet<UserReport> UserReports => Set<UserReport>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<UserProfile>(entity =>
        {
            entity.ToTable("user_profiles");

            entity.HasKey(e => e.Id);

            entity.HasIndex(e => e.FirebaseUid)
                .IsUnique();

            entity.Property(e => e.FirebaseUid)
                .IsRequired()
                .HasMaxLength(128);

            entity.Property(e => e.Email)
                .HasMaxLength(256);

            entity.Property(e => e.Nickname)
                .IsRequired()
                .HasMaxLength(40);

            entity.Property(e => e.Gender)
                .HasConversion<string>()
                .HasMaxLength(24);

            entity.Property(e => e.InterestedIn)
                .HasConversion<string>()
                .HasMaxLength(24);

            entity.Property(e => e.MinAgePreference)
                .HasDefaultValue(18);

            entity.Property(e => e.MaxAgePreference)
                .HasDefaultValue(99);

            entity.Property(e => e.Bio)
                .HasMaxLength(200);

            entity.Property(e => e.PreferredLanguage)
                .IsRequired()
                .HasMaxLength(5)
                .HasDefaultValue("en");

            entity.Property(e => e.CreatedAt)
                .HasDefaultValueSql("NOW()");
        });

        modelBuilder.Entity<DeviceToken>(entity =>
        {
            entity.ToTable("device_tokens");

            entity.HasKey(e => e.Id);

            entity.HasIndex(e => e.FirebaseUid)
                .IsUnique();

            entity.Property(e => e.FirebaseUid)
                .IsRequired()
                .HasMaxLength(128);

            entity.Property(e => e.Platform)
                .IsRequired()
                .HasMaxLength(16);

            entity.Property(e => e.FcmToken)
                .HasMaxLength(512);

            entity.Property(e => e.VoipToken)
                .HasMaxLength(512);

            entity.Property(e => e.UpdatedAt)
                .HasDefaultValueSql("NOW()");
        });

        modelBuilder.Entity<UserBlock>(entity =>
        {
            entity.ToTable("user_blocks");

            entity.HasKey(e => e.Id);

            entity.HasIndex(e => new { e.BlockerFirebaseUid, e.BlockedFirebaseUid })
                .IsUnique();

            entity.HasIndex(e => e.BlockedFirebaseUid);

            entity.Property(e => e.BlockerFirebaseUid)
                .IsRequired()
                .HasMaxLength(128);

            entity.Property(e => e.BlockedFirebaseUid)
                .IsRequired()
                .HasMaxLength(128);

            entity.Property(e => e.CreatedAt)
                .HasDefaultValueSql("NOW()");
        });

        modelBuilder.Entity<UserReport>(entity =>
        {
            entity.ToTable("user_reports");

            entity.HasKey(e => e.Id);

            entity.HasIndex(e => e.ReportedFirebaseUid);

            entity.Property(e => e.ReporterFirebaseUid)
                .IsRequired()
                .HasMaxLength(128);

            entity.Property(e => e.ReportedFirebaseUid)
                .IsRequired()
                .HasMaxLength(128);

            entity.Property(e => e.RoomId)
                .HasMaxLength(128);

            entity.Property(e => e.Reason)
                .IsRequired()
                .HasMaxLength(100);

            entity.Property(e => e.Details)
                .HasMaxLength(1000);

            entity.Property(e => e.CreatedAt)
                .HasDefaultValueSql("NOW()");
        });
    }
}
