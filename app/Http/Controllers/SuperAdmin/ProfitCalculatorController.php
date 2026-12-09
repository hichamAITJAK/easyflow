<?php

namespace App\Http\Controllers\SuperAdmin;

use App\Http\Controllers\Controller;
use Inertia\Inertia;
use Inertia\Response;

class ProfitCalculatorController extends Controller
{
    /**
     * Standalone per-unit profit calculator, in the super admin panel:
     * every figure is entered by hand and computed client-side, so this
     * only renders the page.
     */
    public function index(): Response
    {
        return Inertia::render('super-admin/profit-calculator/index');
    }
}
