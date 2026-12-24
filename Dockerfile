# syntax=docker/dockerfile:1.7
# ── Build stage ──────────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY Directory.Build.props Iftiqad.slnx ./
COPY src/Iftiqad.Domain/Iftiqad.Domain.csproj src/Iftiqad.Domain/
COPY src/Iftiqad.Application/Iftiqad.Application.csproj src/Iftiqad.Application/
COPY src/Iftiqad.Infrastructure/Iftiqad.Infrastructure.csproj src/Iftiqad.Infrastructure/
COPY src/Iftiqad.Api/Iftiqad.Api.csproj src/Iftiqad.Api/
RUN dotnet restore src/Iftiqad.Api/Iftiqad.Api.csproj

COPY src/ src/
RUN dotnet publish src/Iftiqad.Api/Iftiqad.Api.csproj -c Release -o /app/publish \
    --no-restore /p:UseAppHost=false /p:DebugType=None /p:DebugSymbols=false

# ── Runtime stage ───────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl tzdata \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build /app/publish ./
RUN mkdir -p /app/App_Data/blob /app/App_Data/mail /app/logs \
    && chown -R app:app /app/App_Data /app/logs

ENV ASPNETCORE_ENVIRONMENT=Production \
    ASPNETCORE_URLS=http://+:8080 \
    DOTNET_EnableDiagnostics=0

USER app
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD curl -fsS http://localhost:8080/health || exit 1

ENTRYPOINT ["dotnet", "Iftiqad.Api.dll"]
