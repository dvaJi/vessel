# Wants far more memory than the test allows a build.
FROM busybox:1.37
RUN head -c 1500000000 /dev/zero | tail -c 1400000000 | wc -c
