# The hosted half in one image: the web app and the Java server behind one address.
# Your computer half (computer/) is not in here on purpose: it stays with you.
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM maven:3.9.11-eclipse-temurin-21 AS server
WORKDIR /app
COPY backend/pom.xml ./
COPY backend/src ./src
COPY --from=web /web/dist ./src/main/resources/static
RUN mvn -q -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system --no-create-home chomiii
COPY --from=server /app/target/chomiii-backend-0.1.0-SNAPSHOT.jar app.jar
# Sized for a free 512 MB machine.
ENV SPRING_PROFILES_ACTIVE=prod \
    JAVA_TOOL_OPTIONS="-XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xmx160m -Xss512k -XX:MaxMetaspaceSize=144m -XX:ReservedCodeCacheSize=48m"
USER chomiii
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
