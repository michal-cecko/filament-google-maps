import { setOptions, importLibrary } from "@googlemaps/js-api-loader";

/**
 * Convert a `google.maps.places.Place` (new API, camelCase) into the legacy
 * `PlaceResult` shape (snake_case `address_components`, nested `geometry`,
 * `name`, `formatted_address`) consumed by this file's existing handlers.
 * Lets us migrate to PlaceAutocompleteElement without touching the rest of
 * the codebase.
 */
function normalizePlace(place) {
  if (!place) {
    return {};
  }

  const addressComponents = (place.addressComponents || []).map((component) => ({
    short_name: component.shortText,
    long_name: component.longText,
    types: component.types,
  }));

  return {
    address_components: addressComponents,
    formatted_address: place.formattedAddress,
    name: place.displayName,
    place_id: place.id,
    geometry: {
      location: place.location,
      viewport: place.viewport,
    },
  };
}

export default function filamentGoogleGeocomplete({
  setStateUsing,
  debug,
  statePath,
  apiKey,
  filterName,
  reverseGeocodeFields,
  latLngFields,
  types,
  countries,
  isLocation,
  placeField,
  reverseGeocodeUsing,
  hasReverseGeocodeUsing = false,
  minChars, 
  fieldId,
}) {
  // const geocompleteEl = isLocation ? fieldId + "-fgm-address" : fieldId;
  const geoComplete = document.getElementById(fieldId);

  return {
    geocoder: null,
    mapEl: null,
    symbols: {
      "%n": ["street_number"],
      "%z": ["postal_code"],
      "%S": ["street_address", "route"],
      "%A1": ["administrative_area_level_1"],
      "%A2": ["administrative_area_level_2"],
      "%A3": ["administrative_area_level_3"],
      "%A4": ["administrative_area_level_4"],
      "%A5": ["administrative_area_level_5"],
      "%a1": ["administrative_area_level_1"],
      "%a2": ["administrative_area_level_2"],
      "%a3": ["administrative_area_level_3"],
      "%a4": ["administrative_area_level_4"],
      "%a5": ["administrative_area_level_5"],
      "%L": ["locality", "postal_town"],
      "%D": ["sublocality"],
      "%C": ["country"],
      "%c": ["country"],
      "%p": ["premise"],
      "%P": ["premise"],
    },

    init: function (mapEl) {
      console.log("geocomplete init");
      this.mapEl = mapEl;

      this.createAutocomplete();
    },

    async createAutocomplete () {
      setOptions({ key: apiKey })
      const {Map} = await importLibrary("maps");
      const {PlaceAutocompleteElement} = await importLibrary("places");

      if (geoComplete) {
        window.addEventListener(
          "keydown",
          function (e) {
            if (e.key === "U+000A" || e.key === "Enter" || e.code === "Enter") {
              if (e.target.nodeName === "INPUT" && e.target.type === "text") {
                e.preventDefault();
                return false;
              }
            }
          },
          true
        );

        const placeAutocomplete = new PlaceAutocompleteElement({
          includedRegionCodes: Array.isArray(countries) && countries.length > 0
            ? countries
            : undefined,
          types: Array.isArray(types) && types.length > 0 ? types : undefined,
        });

        // Hide the original Livewire-bound input and render the
        // PlaceAutocompleteElement (a Web Component) in its place.
        // The hidden input remains in the DOM for state binding.
        geoComplete.style.display = "none";
        geoComplete.parentNode.insertBefore(placeAutocomplete, geoComplete);

        placeAutocomplete.addEventListener("gmp-select", async (event) => {
          const placePrediction = event.placePrediction;
          if (!placePrediction) {
            return;
          }

          const place = placePrediction.toPlace();
          await place.fetchFields({
            fields: [
              "addressComponents",
              "formattedAddress",
              "location",
              "viewport",
              "displayName",
            ],
          });

          const normalized = normalizePlace(place);

          if (!normalized.geometry || !normalized.geometry.location) {
            window.alert(
              "No details available for input: '" + (normalized.name || "") + "'"
            );
            return;
          }

          this.setLocation(normalized);
          this.updateReverseGeocode(normalized);
          this.updateLatLng(normalized);
        });

        const geoLocate = document.getElementById(statePath + "-geolocate");

        if (geoLocate) {
          this.geocoder = new google.maps.Geocoder();

          geoLocate.addEventListener("click", (event) => {
            if ("geolocation" in navigator) {
              navigator.geolocation.getCurrentPosition((position) => {
                var currentLatitude = position.coords.latitude;
                var currentLongitude = position.coords.longitude;
                var currentLocation = {
                  lat: currentLatitude,
                  lng: currentLongitude,
                };

                this.geocoder
                  .geocode({ location: currentLocation })
                  .then((response) => {
                    if (response.results[0]) {
                      geoComplete.setAttribute(
                        "value",
                        response.results[0].formatted_address
                      );
                      this.setLocation(response.results[0]);
                      this.updateReverseGeocode(response.results[0]);
                      this.updateLatLng(response.results[0]);
                    }
                  });
              });
            }
          });
        }
      }
    },
    setLocation: async function (place) {
      if (isLocation) {
        await setStateUsing(statePath, {
          lat: place.geometry.location.lat(),
          lng: place.geometry.location.lng(),
          formatted_address: place[placeField],
        });
      } else {
        await setStateUsing(statePath, place[placeField]);
      }

      if (filterName) {
        const latPath = filterName + ".latitude";
        const lngPath = filterName + ".longitude";
        const lat = document.getElementById(latPath);
        const lng = document.getElementById(lngPath);

        if (lat && lng) {
          lat.setAttribute("value", place.geometry.location.lat().toString());
          lng.setAttribute("value", place.geometry.location.lng().toString());
          await setStateUsing(
            latPath,
            place.geometry.location.lat().toString()
          );
          await setStateUsing(
            lngPath,
            place.geometry.location.lng().toString()
          );
        }
      }
    },
    updateReverseGeocode: async function (place) {
      if (this.hasReverseGeocode()) {
        if (place.address_components) {
          //await setStateUsing(config.autocomplete, response.results[0].formatted_address);
          const replacements = this.getReplacements(place.address_components);

          for (const field in reverseGeocodeFields) {
            let replaced = reverseGeocodeFields[field];

            for (const replacement in replacements) {
              replaced = replaced
                .split(replacement)
                .join(replacements[replacement]);
            }

            for (const symbol in this.symbols) {
              replaced = replaced.split(symbol).join("");
            }

            replaced = replaced.trim();
            await setStateUsing(field, replaced);
          }
        }

        if (hasReverseGeocodeUsing) {
          reverseGeocodeUsing(place);
        }
      }
    },
    updateLatLng: async function (place) {
      if (Object.keys(latLngFields).length > 0) {
        if (place.geometry) {
          await setStateUsing(
            latLngFields.lat,
            place.geometry.location.lat().toString()
          );
          await setStateUsing(
            latLngFields.lng,
            place.geometry.location.lng().toString()
          );
        }
      }
    },
    getReplacements: function (address_components) {
      let replacements = {};

      address_components.forEach((component) => {
        for (const symbol in this.symbols) {
          if (this.symbols[symbol].indexOf(component.types[0]) !== -1) {
            if (symbol === symbol.toLowerCase()) {
              replacements[symbol] = component.short_name;
            } else {
              replacements[symbol] = component.long_name;
            }
          }
        }
      });

      if (debug) {
        console.log(replacements);
      }

      return replacements;
    },
    hasReverseGeocode: function () {
      return (
        Object.keys(reverseGeocodeFields).length > 0 || hasReverseGeocodeUsing
      );
    },
  };
}
