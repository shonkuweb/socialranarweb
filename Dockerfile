FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html /usr/share/nginx/html/index.html
COPY waitlist /usr/share/nginx/html/waitlist
COPY privacy /usr/share/nginx/html/privacy
COPY delete-account /usr/share/nginx/html/delete-account
COPY child-safety /usr/share/nginx/html/child-safety

EXPOSE 80
