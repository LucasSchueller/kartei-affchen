# Docker-Build in der Cloud-Sitzung

- Der Docker-Build in der Cloud-Sitzung braucht `DOCKER_BUILD_ARGS="--network host --secret id=ca,src=/root/.ccr/ca-bundle.crt"`.
- Ohne diese Angabe hängt `pnpm install` im Build.
