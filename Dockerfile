FROM node:18

RUN apt-get update
RUN apt-get install ffmpeg -y

WORKDIR /srv/app

# dependencies first: this layer is reused while package*.json don't change
COPY package.json package-lock.json /srv/app/
# registry to install from, empty = npmjs: CapRover passes the app's env vars to ARGs
# (NPM_REGISTRY set there), docker-compose from .env; kept out of the repo
ARG NPM_REGISTRY
RUN npm ci ${NPM_REGISTRY:+--registry=$NPM_REGISTRY}

COPY ./ /srv/app
# build here, not when the container starts: CapRover builds the image while the old
# container keeps serving (and a failed build leaves it running)
RUN npm run build

EXPOSE $PORT

# start: migrations + app (start.sh)
CMD ["npm", "run", "start"]

