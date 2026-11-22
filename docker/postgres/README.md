# PostgreSQL container

The development database is configured in the root `docker-compose.yml`. Its
named volume preserves data across container restarts. Schema initialization is
managed by versioned Prisma migrations; avoid adding a second SQL bootstrap path
here so local and containerized schemas remain consistent.

