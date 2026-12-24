using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Iftiqad.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddIftiqadSeasons : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "IftiqadSeasons",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "text", nullable: false),
                    ClassId = table.Column<Guid>(type: "uuid", nullable: true),
                    StartDate = table.Column<DateOnly>(type: "date", nullable: false),
                    EndDate = table.Column<DateOnly>(type: "date", nullable: false),
                    IsClosed = table.Column<bool>(type: "boolean", nullable: false),
                    ClosedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedByUserId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    SchoolId = table.Column<Guid>(type: "uuid", nullable: false),
                    DeletedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_IftiqadSeasons", x => x.Id);
                    table.ForeignKey(
                        name: "FK_IftiqadSeasons_Classes_ClassId",
                        column: x => x.ClassId,
                        principalTable: "Classes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_IftiqadSeasons_Schools_SchoolId",
                        column: x => x.SchoolId,
                        principalTable: "Schools",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "IftiqadSeasonVisits",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    SeasonId = table.Column<Guid>(type: "uuid", nullable: false),
                    ChildId = table.Column<Guid>(type: "uuid", nullable: false),
                    VisitId = table.Column<Guid>(type: "uuid", nullable: true),
                    MarkedByUserId = table.Column<Guid>(type: "uuid", nullable: false),
                    MarkedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    SchoolId = table.Column<Guid>(type: "uuid", nullable: false),
                    DeletedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_IftiqadSeasonVisits", x => x.Id);
                    table.ForeignKey(
                        name: "FK_IftiqadSeasonVisits_Children_ChildId",
                        column: x => x.ChildId,
                        principalTable: "Children",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_IftiqadSeasonVisits_IftiqadSeasons_SeasonId",
                        column: x => x.SeasonId,
                        principalTable: "IftiqadSeasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_IftiqadSeasonVisits_Schools_SchoolId",
                        column: x => x.SchoolId,
                        principalTable: "Schools",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_IftiqadSeasons_ClassId",
                table: "IftiqadSeasons",
                column: "ClassId");

            migrationBuilder.CreateIndex(
                name: "IX_IftiqadSeasons_SchoolId_ClassId_StartDate_EndDate",
                table: "IftiqadSeasons",
                columns: new[] { "SchoolId", "ClassId", "StartDate", "EndDate" });

            migrationBuilder.CreateIndex(
                name: "IX_IftiqadSeasonVisits_ChildId",
                table: "IftiqadSeasonVisits",
                column: "ChildId");

            migrationBuilder.CreateIndex(
                name: "IX_IftiqadSeasonVisits_SchoolId",
                table: "IftiqadSeasonVisits",
                column: "SchoolId");

            migrationBuilder.CreateIndex(
                name: "IX_IftiqadSeasonVisits_SeasonId_ChildId",
                table: "IftiqadSeasonVisits",
                columns: new[] { "SeasonId", "ChildId" },
                unique: true,
                filter: "\"DeletedAt\" IS NULL");

            migrationBuilder.CreateIndex(
                name: "IX_IftiqadSeasonVisits_SeasonId_MarkedAt",
                table: "IftiqadSeasonVisits",
                columns: new[] { "SeasonId", "MarkedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "IftiqadSeasonVisits");

            migrationBuilder.DropTable(
                name: "IftiqadSeasons");
        }
    }
}
