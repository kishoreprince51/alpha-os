"""Numerical validation for alpha.fno.bs_greeks.

Proves analytic Greeks match finite-difference derivatives of the price,
put-call parity holds, and invalid inputs raise EngineError.
"""
import math

import pytest

from alpha import EngineError
from alpha.fno import bs_greeks


def _raw_price(type_, S, K, T, r, sigma):
    """Unrounded Black-Scholes price mirroring bs_greeks formula."""
    S, K, T, r, sigma = float(S), float(K), float(T), float(r), float(sigma)
    T = max(T, 1e-6)
    sigma = max(sigma, 1e-6)
    d1 = (math.log(S / K) + (r + 0.5 * sigma ** 2) * T) / (sigma * math.sqrt(T))
    d2 = d1 - sigma * math.sqrt(T)
    call = S * _ndtr(d1) - K * math.exp(-r * T) * _ndtr(d2)
    if type_.upper() == "CE":
        return call
    return call - S + K * math.exp(-r * T)


def _ndtr(x):
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def _analytic(type_, S, K, T, r, sigma):
    return bs_greeks(S, K, T, r, sigma, type_)


def test_delta_finite_difference():
    S, K, T, r, sigma = 100.0, 100.0, 0.25, 0.065, 0.2
    h = 1e-5
    for typ in ("CE", "PE"):
        fd = (_raw_price(typ, S + h, K, T, r, sigma) - _raw_price(typ, S - h, K, T, r, sigma)) / (2 * h)
        g = _analytic(typ, S, K, T, r, sigma)
        assert abs(fd - g["delta"]) < 1e-3, (typ, fd, g["delta"])


def test_gamma_finite_difference():
    S, K, T, r, sigma = 100.0, 100.0, 0.25, 0.065, 0.2
    h = 1e-4
    up = _raw_price("CE", S + h, K, T, r, sigma)
    mid = _raw_price("CE", S, K, T, r, sigma)
    dn = _raw_price("CE", S - h, K, T, r, sigma)
    fd = (up - 2 * mid + dn) / (h * h)
    g = _analytic("CE", S, K, T, r, sigma)
    assert abs(fd - g["gamma"]) < 1e-2, (fd, g["gamma"])


def test_vega_finite_difference():
    S, K, T, r, sigma = 100.0, 100.0, 0.25, 0.065, 0.2
    h = 1e-6
    up = _raw_price("CE", S, K, T, r, sigma + h)
    dn = _raw_price("CE", S, K, T, r, sigma - h)
    fd_per_unit = (up - dn) / (2 * h)
    fd_per_point = fd_per_unit / 100.0
    g = _analytic("CE", S, K, T, r, sigma)
    assert abs(fd_per_point - g["vega"]) < 1e-3, (fd_per_point, g["vega"])


def test_theta_finite_difference():
    S, K, T, r, sigma = 100.0, 100.0, 0.25, 0.065, 0.2
    h = 1e-6
    p_now = _raw_price("CE", S, K, T, r, sigma)
    p_later = _raw_price("CE", S, K, T - h, r, sigma)
    fd_theta_per_day = (p_later - p_now) / (h * 365.0)
    g = _analytic("CE", S, K, T, r, sigma)
    assert abs(fd_theta_per_day - g["theta"]) < 1e-2, (fd_theta_per_day, g["theta"])


def test_put_call_parity():
    S, K, T, r, sigma = 100.0, 100.0, 0.25, 0.065, 0.2
    c = bs_greeks(S, K, T, r, sigma, "CE")["price"]
    p = bs_greeks(S, K, T, r, sigma, "PE")["price"]
    parity = c - p - (S - K * math.exp(-r * T))
    assert abs(parity) < 0.01, parity


def test_invalid_inputs_raise():
    with pytest.raises(EngineError):
        bs_greeks(0, 100, 0.25, 0.065, 0.2, "CE")
    with pytest.raises(EngineError):
        bs_greeks(100, 100, 0.25, 0.065, 0, "CE")
    with pytest.raises(EngineError):
        bs_greeks(100, 0, 0.25, 0.065, 0.2, "CE")
