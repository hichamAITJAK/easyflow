<?php

use App\Enums\UserRole;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

test('a page is never stored by the browser, as HTML or as Inertia JSON', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);

    $html = $this->actingAs($admin)->get(route('dashboard'))->assertOk();
    $json = $this->actingAs($admin)->get(route('dashboard'), ['X-Inertia' => 'true']);

    expect($html->headers->get('Cache-Control'))->toContain('no-store')
        ->and($json->headers->get('Cache-Control'))->toContain('no-store');
});

test('the login page is not stored either', function () {
    expect($this->get(route('login'))->headers->get('Cache-Control'))->toContain('no-store');
});
