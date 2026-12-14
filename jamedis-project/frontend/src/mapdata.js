var simplemaps_countrymap_mapdata={
  main_settings: {
    //General settings
		width: "responsive", //or 'responsive'
    background_color: "#FFFFFF",
    background_transparent: "yes",
    border_color: "#ffffff",
    pop_ups: "detect",
    
		//State defaults
		state_description: "State description",
    state_color: "#88A4BC",
    state_hover_color: "#3B729F",
    state_url: "",
    border_size: 1.5,
    all_states_inactive: "no",
    all_states_zoomable: "yes",
    
		//Location defaults
		location_description: "Location description",
    location_url: "",
    location_color: "#FF0067",
    location_opacity: 0.8,
    location_hover_opacity: 1,
    location_size: 25,
    location_type: "square",
    location_image_source: "frog.png",
    location_border_color: "#FFFFFF",
    location_border: 2,
    location_hover_border: 2.5,
    all_locations_inactive: "no",
    all_locations_hidden: "no",
    
		//Label defaults
		label_color: "#ffffff",
    label_hover_color: "#ffffff",
    label_size: 16,
    label_font: "Arial",
    label_display: "auto",
    label_scale: "yes",
    hide_labels: "no",
    hide_eastern_labels: "no",
   
		//Zoom settings
		zoom: "yes",
    manual_zoom: "yes",
    back_image: "no",
    initial_back: "no",
    initial_zoom: "-1",
    initial_zoom_solo: "no",
    region_opacity: 1,
    region_hover_opacity: 0.6,
    zoom_out_incrementally: "yes",
    zoom_percentage: 0.99,
    zoom_time: 0.5,
    
		//Popup settings
		popup_color: "white",
    popup_opacity: 0.9,
    popup_shadow: 1,
    popup_corners: 5,
    popup_font: "12px/1.5 Verdana, Arial, Helvetica, sans-serif",
    popup_nocss: "no",
    
		//Advanced settings
		div: "map",
    auto_load: "yes",
    url_new_tab: "no",
    images_directory: "default",
    fade_time: 0.1,
    link_text: "View Website"
  },
  state_specific: {
    JM01: {
      name: "Kingston",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM02: {
      name: "Saint Andrew",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM03: {
      name: "Saint Thomas",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM04: {
      name: "Portland",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM05: {
      name: "Saint Mary",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM06: {
      name: "Saint Ann",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM07: {
      name: "Trelawny",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM08: {
      name: "Saint James",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM09: {
      name: "Hanover",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM10: {
      name: "Westmoreland",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM11: {
      name: "Saint Elizabeth",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM12: {
      name: "Manchester",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM13: {
      name: "Clarendon",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    },
    JM14: {
      name: "Saint Catherine",
      description: "default",
      color: "default",
      hover_color: "default",
      url: "default"
    }
  },
  locations: {
    "0": {
      name: "Kingston",
      lat: "18.0",
      lng: "-76.8"
    }
  },
  labels: {
    JM01: {
      name: "Kingston",
      parent_id: "JM01"
    },
    JM02: {
      name: "Saint Andrew",
      parent_id: "JM02"
    },
    JM03: {
      name: "Saint Thomas",
      parent_id: "JM03"
    },
    JM04: {
      name: "Portland",
      parent_id: "JM04"
    },
    JM05: {
      name: "Saint Mary",
      parent_id: "JM05"
    },
    JM06: {
      name: "Saint Ann",
      parent_id: "JM06"
    },
    JM07: {
      name: "Trelawny",
      parent_id: "JM07"
    },
    JM08: {
      name: "Saint James",
      parent_id: "JM08"
    },
    JM09: {
      name: "Hanover",
      parent_id: "JM09"
    },
    JM10: {
      name: "Westmoreland",
      parent_id: "JM10"
    },
    JM11: {
      name: "Saint Elizabeth",
      parent_id: "JM11"
    },
    JM12: {
      name: "Manchester",
      parent_id: "JM12"
    },
    JM13: {
      name: "Clarendon",
      parent_id: "JM13"
    },
    JM14: {
      name: "Saint Catherine",
      parent_id: "JM14"
    }
  }
};