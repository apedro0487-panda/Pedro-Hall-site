<?php

use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Meridian API v1 Routes (Laravel 12 + Sanctum + RBAC)
|--------------------------------------------------------------------------
*/

Route::prefix('v1')->group(function () {
    Route::post('/auth/register', [\App\Http\Controllers\Api\V1\AuthController::class, 'register']);
    Route::post('/auth/login', [\App\Http\Controllers\Api\V1\AuthController::class, 'login']);

    Route::get('/products', [\App\Http\Controllers\Api\V1\ProductController::class, 'index']);
    Route::get('/products/{slug}', [\App\Http\Controllers\Api\V1\ProductController::class, 'show']);
    Route::get('/ads/serve', [\App\Http\Controllers\Api\V1\AdDeliveryController::class, 'serve']);
    Route::post('/ads/track', [\App\Http\Controllers\Api\V1\AdDeliveryController::class, 'track']);
    Route::post('/payments/webhook', [\App\Http\Controllers\Api\V1\PaymentWebhookController::class, 'handle']);

    Route::middleware(['auth:sanctum', 'throttle:api'])->group(function () {
        Route::get('/auth/me', [\App\Http\Controllers\Api\V1\AuthController::class, 'me']);
        Route::post('/auth/logout', [\App\Http\Controllers\Api\V1\AuthController::class, 'logout']);

        Route::get('/cart', [\App\Http\Controllers\Api\V1\CartController::class, 'show']);
        Route::post('/cart/items', [\App\Http\Controllers\Api\V1\CartController::class, 'addItem']);
        Route::post('/orders', [\App\Http\Controllers\Api\V1\OrderController::class, 'store']);

        Route::middleware('role:seller,admin')->group(function () {
            Route::apiResource('products', \App\Http\Controllers\Api\V1\ProductController::class)->except(['index', 'show']);
            Route::patch('/orders/{order}/status', [\App\Http\Controllers\Api\V1\OrderController::class, 'updateStatus']);
        });

        Route::middleware('role:seller,advertiser,admin')->group(function () {
            Route::post('/campaigns', [\App\Http\Controllers\Api\V1\CampaignController::class, 'store']);
        });

        Route::middleware('role:publisher,admin')->group(function () {
            Route::post('/campaigns/{campaign}/review', [\App\Http\Controllers\Api\V1\CampaignController::class, 'review']);
            Route::apiResource('ad-placements', \App\Http\Controllers\Api\V1\AdPlacementController::class);
        });

        Route::middleware('role:admin')->prefix('admin')->group(function () {
            Route::get('/users', [\App\Http\Controllers\Api\V1\AdminController::class, 'users']);
            Route::patch('/users/{user}/role', [\App\Http\Controllers\Api\V1\AdminController::class, 'updateRole']);
            Route::get('/audit-logs', [\App\Http\Controllers\Api\V1\AdminController::class, 'auditLogs']);
        });
    });
});
