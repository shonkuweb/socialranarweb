# Social Ranar Web

Static site hosting the legal and compliance pages required for Google Play (`com.socialranar.app`).

## Routes
- `/` — Landing page
- `/privacy` — Privacy Policy
- `/delete-account` — Account & Data Deletion instructions
- `/child-safety` — Child Safety & CSAE Prevention Standards

## Deploy with Docker
```bash
docker build -t socialranarweb .
docker run -d -p 8080:80 --name socialranarweb --restart unless-stopped socialranarweb
```
