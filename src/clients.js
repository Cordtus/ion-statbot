import config from '../config.js'
import { throwError } from './errors.js';

import axios from 'axios';
import osmosis from 'osmojs';

import CoinGecko from 'coingecko-api';
const CoinGeckoClient = new CoinGecko();

const LCDClient = osmosis.osmosis.gamm.v1beta1.LCDQueryClient;
const osmoClient = new LCDClient({ restEndpoint: config.osmoLCDurl });

// Numia API base URL
const NUMIA_API_URL = 'https://public-osmosis-api.numia.xyz';

/**
 * Maps timeframe values (in minutes) to CoinGecko days parameter
 * CoinGecko OHLC endpoint accepts: 1, 7, 14, 30, 90, 180, 365, max
 * @param {number} tfMinutes - Timeframe in minutes
 * @returns {string} - CoinGecko days parameter
 */
function timeframeToCoinGeckoDays(tfMinutes) {
	if (tfMinutes <= 60) return '1';
	if (tfMinutes <= 240) return '7';
	if (tfMinutes <= 720) return '14';
	if (tfMinutes <= 1440) return '30';
	if (tfMinutes <= 10080) return '90';
	return '365';
}

/**
 * Fetches OHLC data from CoinGecko API for chart generation
 * @param {string} coinId - CoinGecko coin ID (e.g., 'osmosis', 'cosmos')
 * @param {number} tfMinutes - Timeframe in minutes (maps to days)
 * @returns {Array|false} - OHLC data formatted for lightweight-charts or false on error
 */
async function fetchCoinGeckoOHLC(coinId, tfMinutes) {
	const days = timeframeToCoinGeckoDays(tfMinutes);
	try {
		const res = await CoinGeckoClient.coins.fetchCoinOHLC(coinId, { days, vs_currency: 'usd' });
		if (res.success && res.data && res.data.length > 0) {
			// Transform CoinGecko format [timestamp, open, high, low, close]
			// to lightweight-charts format { time, open, high, low, close }
			const ohlcData = res.data.map(candle => ({
				time: Math.floor(candle[0] / 1000),
				open: candle[1],
				high: candle[2],
				low: candle[3],
				close: candle[4]
			}));
			console.log('> fetched CoinGecko OHLC for ' + coinId + ' (' + days + ' days)');
			return ohlcData;
		}
		return false;
	} catch (e) {
		throwError(e);
		return false;
	}
}

/**
 * Fetches OSMO burn/supply statistics from Numia API
 * @returns {Object|false} - { lastUpdate, totalSupply, burntSupply, circulatingSupply } or false on error
 */
async function fetchBurnStats() {
	try {
		const res = await axios.get(`${NUMIA_API_URL}/supply/v1/metrics`);
		console.log('> fetched burn statistics from Numia');
		return res.data;
	} catch (e) {
		throwError(e);
		return false;
	}
}

import { GoogleSpreadsheet } from 'google-spreadsheet';
const gDoc = new GoogleSpreadsheet(config.googleSheetID);

function getImperatorUrl(method, params) {
    var url = config.imperatorUrl;
    switch (method) {
        case 'healthcheck': return url + '/health/v1/check';
        case 'ibc/all': return url + '/ibc/v1/all';
        case 'pools/all': return url + '/pools/v2/all?low_liquidity=' + params.low_liquidity;
        case 'pools/liquidity/chart': return url + '/pools/v2/liquidity/' + params.pool_id + '/chart';
        case 'pools/volume/chart': return url + '/pools/v2/volume/' + params.pool_id + '/chart';
        case 'tokens/all': return url + '/tokens/v2/all';
        case 'tokens/historical/chart': return url + '/tokens/v2/historical/' + params.symbol + '/chart?tf=' + params.timeframe;
        case 'tokens/liquidity/chart': return url + '/tokens/v2/liquidity/' + params.symbol + '/chart';
        case 'tokens/volume/chart': return url + '/tokens/v2/volume/' + params.symbol + '/chart';
        case 'metrics': return url + '/overview/v1/metrics';
        case 'liquidity/historical/chart': return url + '/liquidity/v2/historical/chart';
        case 'volume/historical/chart': return url + '/volume/v2/historical/chart';
        case 'apr/staking': return url + '/apr/v2/staking';
        case 'apr/all': return url + '/apr/v2/all';
    }
    return false;
}

async function fetchOsmoLCD(method, params) {
    try {
        var res = await osmoClient.request(method, params);
    }
    catch (e) {
        throwError(e);
        return false;
    }
    console.log('> fetched OsmoLCD ' + method);
    return res;
}

async function fetchImperator(method, params) {
    try {
        var res = await axios.get(getImperatorUrl(method, params));
    }
    catch (e) {
        throwError(e);
        return false;
    }
    res = res.data;
    if (method != 'healthcheck') {
        console.log('> fetched Imperator ' + method);
    }
    return res;
}

/**
 * Fetches all tokens data from Numia API
 * @returns {Array|false} - Array of token objects or false on error
 */
async function fetchNumiaTokens() {
    try {
        const res = await axios.get(`${NUMIA_API_URL}/tokens/v2/all`);
        console.log('> fetched Numia tokens (' + res.data.length + ' tokens)');
        return res.data;
    } catch (e) {
        throwError(e);
        return false;
    }
}

/**
 * Fetches single token data from Numia API
 * @param {string} symbol - Token symbol (uppercase, e.g., 'OSMO', 'ATOM')
 * @returns {Object|false} - Token object or false on error
 */
async function fetchNumiaToken(symbol) {
    try {
        const res = await axios.get(`${NUMIA_API_URL}/tokens/v2/${symbol.toUpperCase()}`);
        if (res.data && res.data.length > 0) {
            console.log('> fetched Numia token ' + symbol);
            return res.data[0];
        }
        return false;
    } catch (e) {
        throwError(e);
        return false;
    }
}

/**
 * Fetches historical OHLCV data from Numia API for chart generation
 * @param {string} symbol - Token symbol (uppercase, e.g., 'OSMO', 'ATOM')
 * @param {number} tfMinutes - Timeframe in minutes
 * @returns {Array|false} - OHLCV data formatted for lightweight-charts or false on error
 */
async function fetchNumiaHistorical(symbol, tfMinutes) {
    try {
        const res = await axios.get(`${NUMIA_API_URL}/tokens/v2/historical/${symbol.toUpperCase()}/chart?tf=${tfMinutes}`);
        if (res.data && res.data.length > 0) {
            // Numia format: { time, open, high, low, close, volume }
            // Already compatible with lightweight-charts
            console.log('> fetched Numia historical for ' + symbol + ' (' + res.data.length + ' candles)');
            return res.data;
        }
        return false;
    } catch (e) {
        throwError(e);
        return false;
    }
}

/**
 * Fetches earn strategies (includes staking APR) from Numia API
 * @returns {Array|false} - Array of earn strategy objects or false on error
 */
async function fetchNumiaEarnStrategies() {
    try {
        const res = await axios.get(`${NUMIA_API_URL}/earn/strategies`);
        console.log('> fetched Numia earn strategies');
        return res.data;
    } catch (e) {
        throwError(e);
        return false;
    }
}

/**
 * Extracts staking APR from Numia earn strategies
 * @param {Array} strategies - Array from fetchNumiaEarnStrategies
 * @returns {number|null} - Staking APR as percentage or null if not found
 */
function getNumiaStakingApr(strategies) {
    if (!strategies) return null;
    const stakingStrategy = strategies.find(s => s.id === 'osmo-staking');
    if (stakingStrategy && stakingStrategy.apr) {
        return stakingStrategy.apr * 100; // Convert to percentage
    }
    return null;
}

export {
    fetchImperator,
    fetchOsmoLCD,
    fetchCoinGeckoOHLC,
    fetchBurnStats,
    fetchNumiaTokens,
    fetchNumiaToken,
    fetchNumiaHistorical,
    fetchNumiaEarnStrategies,
    getNumiaStakingApr,
    CoinGeckoClient,
    gDoc
}