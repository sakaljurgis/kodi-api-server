An API server for personal [KODI plugin](https://github.com/sakaljurgis/plugin.video.sklk).

## Description

A rewrite attempt from "vanilla" node.js into framework based (Nest.js).

## Running the app

```bash
$ cp .env.example .env

# edit .env file to match your environment
# make sure all folders exists

# start docker containers
$ docker-compose up -d
```
visit http://localhost:3000/if (or whatever port you have provided in .env file)
[KODI plugin](https://github.com/sakaljurgis/plugin.video.sklk) should be able to connect to this server with the following settings:
- api url: http://localhost:3000/api
- video url: http://localhost:3000

## Migrations (run inside docker container)

```bash
# enter docker container
docker exec -it kodi-api-server_server_1 bash

# create migration
$ npm run typeorm:create-migration -name=CreateFilesTable

# run migration
$ npm run typeorm:run-migrations
```

## Backups

With `BACKUP_FOLDER` set (a folder on another disk, in docker a volume) the db folder is copied there every day, to a
folder named by the date, unless nothing changed. Kept: the last 8 days, one for each of the last 8 weeks and the last 3
made before a database migration (`…_before-migration`). To keep one for good, rename its folder.

To restore one (it replaces what's in the db folder now):

```bash
# stop the app first, then
$ rm -f <db folder>/*.sqlite-journal
$ cp <backup folder>/2026-12-17/* <db folder>/
# start the app
```

A `_before-migration` one is for the app's version before the update: the newer one runs the migration again when it
starts.

## Test

this app is not tested 😞

## License

No licence
