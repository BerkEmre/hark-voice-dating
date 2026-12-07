using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Hark.Api.Migrations;

/// <inheritdoc />
public partial class _20261207114814_AddModerationTables : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "user_blocks",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                BlockerFirebaseUid = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: false),
                BlockedFirebaseUid = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: false),
                CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false, defaultValueSql: "NOW()")
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_user_blocks", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "user_reports",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                ReporterFirebaseUid = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: false),
                ReportedFirebaseUid = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: false),
                RoomId = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: true),
                Reason = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                Details = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                EmailSent = table.Column<bool>(type: "boolean", nullable: false),
                CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false, defaultValueSql: "NOW()")
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_user_reports", x => x.Id);
            });

        migrationBuilder.CreateIndex(
            name: "IX_user_blocks_BlockedFirebaseUid",
            table: "user_blocks",
            column: "BlockedFirebaseUid");

        migrationBuilder.CreateIndex(
            name: "IX_user_blocks_BlockerFirebaseUid_BlockedFirebaseUid",
            table: "user_blocks",
            columns: new[] { "BlockerFirebaseUid", "BlockedFirebaseUid" },
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_user_reports_ReportedFirebaseUid",
            table: "user_reports",
            column: "ReportedFirebaseUid");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "user_blocks");

        migrationBuilder.DropTable(
            name: "user_reports");
    }
}
