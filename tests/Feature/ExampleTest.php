<?php

it('sends the home page on to the dashboard', function () {
    $this->get('/')->assertRedirect(route('dashboard'));
});
