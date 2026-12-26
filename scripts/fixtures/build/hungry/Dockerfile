# Wants far more memory than the test allows a build: `tail` keeps a line without an end.
FROM busybox:1.37
RUN head -c 3000000000 /dev/zero | tail -n 1 > /dev/null
