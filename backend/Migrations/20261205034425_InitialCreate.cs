using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Hark.Api.Migrations;

/// <inheritdoc />
public partial class _20261205034425_InitialCreate : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "user_profiles",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                FirebaseUid = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: false),
                Email = table.Column<string>(type: "character varying(256)", maxLength: 256, nullable: false),
                Nickname = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                BirthDate = table.Column<DateOnly>(type: "date", nullable: false),
                Gender = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                InterestedIn = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                MinAgePreference = table.Column<int>(type: "integer", nullable: false, defaultValue: 18),
                MaxAgePreference = table.Column<int>(type: "integer", nullable: false, defaultValue: 99),
                Bio = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                Interests = table.Column<List<string>>(type: "text[]", nullable: false),
                PreferredLanguage = table.Column<string>(type: "character varying(5)", maxLength: 5, nullable: false, defaultValue: "en"),
                IsProfileComplete = table.Column<bool>(type: "boolean", nullable: false),
                CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false, defaultValueSql: "NOW()")
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_user_profiles", x => x.Id);
            });

        migrationBuilder.CreateIndex(
            name: "IX_user_profiles_FirebaseUid",
            table: "user_profiles",
            column: "FirebaseUid",
            unique: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "user_profiles");
    }
}
