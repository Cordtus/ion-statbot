import config from '../config.js'
import cgids from '../coingecko_ids.js';

import { fetchImperator, fetchOsmoLCD, CoinGeckoClient, fetchNumiaTokens, fetchNumiaEarnStrategies, getNumiaStakingApr } from './clients.js';
import { fixPoolArray, filterAPRs } from './helperfunctions.js';
import { throwError } from './errors.js';


async function resolveOsmoStakingStats() {
    let res = await fetchOsmoLCD('/cosmos/staking/v1beta1/params');
    let totalVals = parseInt(res.params.max_validators);
    res = await fetchOsmoLCD('/cosmos/bank/v1beta1/supply_without_offset/uosmo');
    let osmoSupply = parseInt(res.amount.amount);
    let totalBonded = 0;
    let nextKey = "";
    let validators = [];
    while (nextKey != null) {
        let res = await fetchOsmoLCD('/cosmos/staking/v1beta1/validators', { "params": { "pagination.key": nextKey } });
        nextKey = res.pagination.next_key;
        res = res.validators;
        res.forEach((validator) => {
            validators.push(validator);
        });
    }
    validators.forEach((validator) => {
        if (validator.status == 'BOND_STATUS_BONDED') {
            totalBonded = totalBonded + parseInt(validator.delegator_shares);
        }
    });
    let lastBlock = await fetchOsmoLCD('/cosmos/base/tendermint/v1beta1/blocks/latest');
    lastBlock = lastBlock.block;
    return {
        "latestBlockHeight": lastBlock.header.height,
        "latestBlockTime": new Date(lastBlock.header.time).toISOString(),
        "numBondedValidators": totalVals,
        "totalBondedOsmo": totalBonded,
        "osmoCirculatingSupply": osmoSupply,
        "bondedRatio": totalBonded / osmoSupply * 100,
        "validators": validators,
        "lastUpdated": new Date().toISOString()
    };
}

async function runImperatorHealthCheck() {
    console.log("running Imperator healthcheck... URL: " + config.imperatorUrl);
    let res = await fetchImperator("healthcheck");
    if (res) {
        console.log("> Imperator responding");
    }
    else {
        console.log("Imperator ERROR!");
    }
    return res;
}

/**
 * Health check for Numia API - fetches a single token to verify connectivity
 * @returns {boolean} - true if API is responding, false otherwise
 */
async function runNumiaHealthCheck() {
    console.log("running Numia healthcheck... URL: https://public-osmosis-api.numia.xyz");
    let tokens = await fetchNumiaTokens();
    if (tokens && tokens.length > 0) {
        console.log("> Numia responding (" + tokens.length + " tokens available)");
        return tokens;
    }
    console.log("Numia ERROR!");
    return false;
}

async function runOsmoLCDhealthCheck() {
    console.log("running OsmoLCD healthcheck... URL: " + config.osmoLCDurl);
    let caughtUp = false;
    let syncing = null;
    let lastBlock = {};
    let res = await fetchOsmoLCD('/cosmos/base/tendermint/v1beta1/syncing');
    if (!res) {
        console.log("OsmoLCD ERROR!");
    }
    else {
        console.log("> OsmoLCD responding");
        syncing = res.syncing;
        if (!syncing) {
            caughtUp = true;
        }
    }
    res = await fetchOsmoLCD('/cosmos/base/tendermint/v1beta1/blocks/latest');
    if (res) {
        lastBlock = res;
        return {
            "caughtUp": caughtUp,
            "latestBlockHeight": lastBlock.block.header.height,
            "latestBlockTime": new Date(lastBlock.block.header.time).toISOString()
        }
    }
    else {
        return {
            "caughtUp": caughtUp,
            "latestBlockHeight": null,
            "latestBlockTime": null
        }
    }
}

async function runCoinGeckoHealthCheck() {
    console.log("running Coingecko healthcheck...");
    try {
        var res = await CoinGeckoClient.ping();
    }
    catch (e) {
        throwError(e)
        console.log("Coingecko ERROR!");
        return false;
    }
    console.log("> Coingecko says:" + res.data.gecko_says);
    return res.data;
}

//async function fetchCoin(cgid) {

//}


async function fetchGeckoData(tokens) {
    let ids = cgids.tokens;
    tokens.forEach((token) => {
        ids.forEach((cgtoken) => {
            if (token.symbol.toLowerCase() == cgtoken.osmo_symbol.toLowerCase()) {
                if (cgtoken.id) {
                    token.coingecko = {
                        "id": cgtoken.id
                    }
                }
            }
        });
        if (token.hasOwnProperty('coingecko')) {
            //token = await fetchCoin(token.coingecko.id);
        }
        else {
            console.log('WARN: no coingecko data found for ' + token.symbol);
        }
    });
    return tokens;
}

async function fetchImperatorData() {
    return {
        "metrics": await fetchImperator("metrics"),
        "ibc": await fetchImperator("ibc/all"),
        "tokens": await fetchImperator("tokens/all"),
        "pools": fixPoolArray(await fetchImperator("pools/all", { "low_liquidity": true })),
        "apr_staking": await fetchImperator("apr/staking"),
        "apr_all": filterAPRs(await fetchImperator("apr/all")),
        "lastUpdated": new Date().toISOString()
    }
}

/**
 * Fetches Osmosis data from Numia API (replacement for Imperator)
 * @param {Array} tokens - Token data already fetched from health check
 * @returns {Object} - Osmosis data object compatible with existing code
 */
async function fetchNumiaData(tokens) {
    // Get earn strategies for staking APR
    const earnStrategies = await fetchNumiaEarnStrategies();
    const stakingApr = getNumiaStakingApr(earnStrategies);

    // Calculate aggregate metrics from token data
    let totalLiquidity = 0;
    let totalVolume24h = 0;
    tokens.forEach(token => {
        if (token.liquidity) totalLiquidity += token.liquidity;
        if (token.volume_24h) totalVolume24h += token.volume_24h;
    });

    // Filter to only tokens with actual data (non-null prices)
    const activeTokens = tokens.filter(t => t.price !== null && t.liquidity > 0);

    return {
        "metrics": {
            "liquidity_usd": totalLiquidity,
            "liquidity_usd_24h": 0, // Not available from Numia public API
            "volume_24h": totalVolume24h,
            "volume_24h_change": 0 // Not available from Numia public API
        },
        "ibc": [], // IBC data not available from Numia public API
        "tokens": activeTokens,
        "pools": [], // Pool data not available from Numia public API
        "apr_staking": stakingApr || 0,
        "apr_all": [], // Per-pool APR not available, but earn strategies has some data
        "earn_strategies": earnStrategies || [],
        "lastUpdated": new Date().toISOString()
    }
}


export {
    runImperatorHealthCheck,
    runNumiaHealthCheck,
    runOsmoLCDhealthCheck,
    runCoinGeckoHealthCheck,
    fetchImperatorData,
    fetchNumiaData,
    resolveOsmoStakingStats,
    fetchGeckoData,
}