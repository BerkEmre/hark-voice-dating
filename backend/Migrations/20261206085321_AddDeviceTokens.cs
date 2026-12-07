using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Hark.Api.Migrations;

/// <inheritdoc />
public partial class _20261206085321_AddDeviceTokens : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "device_tokens",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                FirebaseUid = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: false),
                Platform = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                FcmToken = table.Column<string>(type: "character varying(512)", maxLength: 512, nullable: true),
                VoipToken = table.Column<string>(type: "character varying(512)", maxLength: 512, nullable: true),
                UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false, defaultValueSql: "NOW()")
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_device_tokens", x => x.Id);
            });

        migrationBuilder.CreateIndex(
            name: "IX_device_tokens_FirebaseUid",
            table: "device_tokens",
            column: "FirebaseUid",
            unique: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "device_tokens");
    }
}
