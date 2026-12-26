# App of the build test: says what the build could see.
FROM busybox:1.37
ARG GREETING=none
RUN mkdir /www && echo "greeting=$GREETING" > /www/index.html
RUN --mount=type=secret,id=NPM_TOKEN echo "secret=$(cat /run/secrets/NPM_TOKEN 2>/dev/null | sha256sum | cut -c1-64)" >> /www/index.html
RUN --mount=type=secret,id=GIT_AUTH_TOKEN if [ -s /run/secrets/GIT_AUTH_TOKEN ]; then echo "github=visible"; else echo "github=hidden"; fi >> /www/index.html
RUN --mount=type=secret,id=NPM_TOKEN echo "the build prints $(cat /run/secrets/NPM_TOKEN 2>/dev/null)"
CMD ["sh", "-c", "echo runtime=$RUNTIME_ONLY >> /www/index.html; exec httpd -f -p $PORT -h /www"]
