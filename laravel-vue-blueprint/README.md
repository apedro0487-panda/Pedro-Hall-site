# Meridian Laravel 12 + Vue 3 + MySQL 8 Blueprint (Windows Native)

This folder contains the MySQL 8 DDL schema, Laravel 12 `/api/v1` route architecture, and Vue 3 Pinia starter modules designed for native Windows 10/11 deployment without Docker.

## Windows Setup Steps

1. Install PHP 8.4+, Composer, Node.js 22+, and MySQL 8 natively on Windows.
2. Create a MySQL database `meridian_platform` and import `database/mysql_schema.sql`:
   ```powershell
   mysql -u root -p meridian_platform < database\mysql_schema.sql
   ```
3. Initialize a fresh Laravel 12 project (`composer create-project laravel/laravel backend`), install Sanctum + Reverb + L5-Swagger, copy `backend/routes_api_v1.php`, and run `php artisan queue:work` + `php artisan reverb:start`.
4. Initialize Vue 3 + Vite + Pinia + Vue Router in `frontend/`, install packages with `npm.cmd install`, and start with `npm.cmd run dev`.
